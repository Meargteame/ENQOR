/**
 * Task 4: call screening. A forwarded call only counts as answered when a person at the office
 * presses 1. Voicemail, no answer, busy, a wrong key or a hang-up during the whisper are missed
 * calls: text-back, lead and alert, exactly like any other missed call.
 *
 * Drives the real webhook routes and the real engine against the in-memory database, in local demo
 * mode (signatures are checked separately at the end).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import twilio from "twilio";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
// after() needs a live request; run the deferred work by hand instead.
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { POST as voice } from "@/app/api/twilio/voice/route";
import { POST as screen } from "@/app/api/twilio/voice/screen/route";
import { POST as screenResult } from "@/app/api/twilio/voice/screen-result/route";
import { POST as dialStatus } from "@/app/api/twilio/voice/dial-status/route";
import { runDueJobs } from "@/lib/workflows/runner";
import { WHISPER, callerIdFor, classifyDial } from "@/lib/workflows/call-screening";

const BASE = "http://localhost:3000";
const ORG_ID = "org-1";
const ENQOR_NUMBER = "+15125550199";
const OFFICE = "+15125550100";
const CALLER = "+15125550142";
const CALL = "CA-caller-leg";
const LEG = "CA-office-leg";

function post(path: string, params: Record<string, string>, headers: Record<string, string> = {}) {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams(params).toString(),
  });
}

// The four Twilio requests of one forwarded call.
const callComesIn = () => voice(post("/api/twilio/voice", { CallSid: CALL, From: CALLER, To: ENQOR_NUMBER }));
const officePicksUp = () =>
  screen(post(`/api/twilio/voice/screen?org=${ORG_ID}`, { CallSid: LEG, ParentCallSid: CALL, From: CALLER, To: OFFICE }));
const officePresses = (digits: string) =>
  screenResult(post(`/api/twilio/voice/screen-result?org=${ORG_ID}`, { CallSid: LEG, ParentCallSid: CALL, From: CALLER, To: OFFICE, Digits: digits }));
const callEnds = (DialCallStatus: string, DialCallDuration = "0") =>
  dialStatus(post("/api/twilio/voice/dial-status", { CallSid: CALL, From: CALLER, To: ENQOR_NUMBER, DialCallStatus, DialCallDuration }));

async function drain() {
  for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break;
}
const calls = () => db.rows("calls");
const leads = () => db.rows("leads").filter((l) => l.phone === CALLER);
const textsToCaller = () => db.rows("messages").filter((m) => m.audience === "customer" && m.to_addr === CALLER && m.direction === "outbound");
const staffAlerts = () => db.rows("messages").filter((m) => m.audience === "staff");

/** What every missed call must produce, whatever the reason. */
async function expectMissedCall(reason: string) {
  await drain();
  expect(calls()).toHaveLength(1);
  expect(calls()[0]).toMatchObject({ call_sid: CALL, missed: true, dial_status: reason, from_number: CALLER });
  expect(leads()).toHaveLength(1);
  expect(leads()[0].source).toBe("missed_call");
  expect(textsToCaller()).toHaveLength(1);
  expect(textsToCaller()[0].body).toMatch(/Sorry we missed your call/);
  expect(staffAlerts().some((m) => /Missed call from/.test(m.body))).toBe(true);
}

beforeEach(() => {
  vi.stubEnv("SMS_PROVIDER", "simulated");
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  db = new FakeDb();
  db.rows("organizations").push(
    db.insertRow("organizations", {
      id: ORG_ID,
      name: "Rivera Heating & Air",
      timezone: "America/Chicago",
      sms_number: ENQOR_NUMBER,
      office_phone: OFFICE,
      public_key: "pk_test",
    }),
  );
  db.rows("memberships").push(
    db.insertRow("memberships", { org_id: ORG_ID, user_id: "owner", role: "owner", phone: "+15125550001", email: "owner@rivera.test" }),
  );
});
afterEach(() => vi.unstubAllEnvs());

describe("forwarding the call to the office", () => {
  it("rings the office for 20 s, shows the caller's real number, and screens before connecting", async () => {
    const xml = await (await callComesIn()).text();
    expect(xml).toContain('timeout="20"');
    expect(xml).toContain(`callerId="${CALLER}"`);
    expect(xml).toContain('answerOnBridge="true"');
    expect(xml).toContain(`<Number url="${BASE}/api/twilio/voice/screen?org=${ORG_ID}" method="POST">${OFFICE}</Number>`);
    expect(xml).toContain(`action="${BASE}/api/twilio/voice/dial-status"`);
  });

  it("falls back to the ENQOR number when the caller's number is withheld", () => {
    expect(callerIdFor("+266696687", ENQOR_NUMBER)).toBe(ENQOR_NUMBER); // Twilio's "anonymous"
    expect(callerIdFor("anonymous", ENQOR_NUMBER)).toBe(ENQOR_NUMBER);
    expect(callerIdFor(undefined, ENQOR_NUMBER)).toBe(ENQOR_NUMBER);
    expect(callerIdFor("(512) 555-0142", ENQOR_NUMBER)).toBe(CALLER);
  });

  it("whispers 'ENQOR call. Press 1 to accept.' to the office, and hangs up if no key is pressed", async () => {
    const xml = await (await officePicksUp()).text();
    expect(xml).toContain(`<Say>${WHISPER}</Say>`);
    expect(xml).toMatch(/<Gather numDigits="1" timeout="5" action="[^"]+\/screen-result\?org=org-1"/);
    expect(xml).toMatch(/<\/Gather><Hangup\/><\/Response>$/);
  });
});

describe("outcomes", () => {
  it("answered with 1: connects the caller and counts as answered (no text, no lead)", async () => {
    await callComesIn();
    await officePicksUp();
    const bridge = await (await officePresses("1")).text();
    expect(bridge).not.toContain("Hangup"); // empty response = connect
    await callEnds("completed", "95");
    await drain();
    expect(calls()).toEqual([expect.objectContaining({ call_sid: CALL, missed: false, dial_status: "completed", duration_s: 95, from_number: CALLER, to_number: ENQOR_NUMBER })]);
    expect(leads()).toHaveLength(0);
    expect(textsToCaller()).toHaveLength(0);
  });

  it("voicemail picks up: hears the whisper, presses nothing → MISSED", async () => {
    await callComesIn();
    await officePicksUp(); // voicemail "answers"; the gather times out and the office leg hangs up
    await callEnds("completed", "12"); // Twilio still says "completed"
    await expectMissedCall("not-accepted");
  });

  it("no answer → MISSED", async () => {
    await callComesIn();
    await callEnds("no-answer");
    await expectMissedCall("no-answer");
  });

  it("busy → MISSED", async () => {
    await callComesIn();
    await callEnds("busy");
    await expectMissedCall("busy");
  });

  it.each([
    ["completed", "not-accepted"],
    ["canceled", "canceled"],
  ])("hang-up during the whisper (Twilio reports %s) → MISSED", async (status, reason) => {
    await callComesIn();
    await officePicksUp();
    await callEnds(status);
    await expectMissedCall(reason);
  });

  it("a key other than 1 hangs up the office leg → MISSED", async () => {
    await callComesIn();
    await officePicksUp();
    expect(await (await officePresses("2")).text()).toContain("<Hangup/>");
    await callEnds("completed", "8");
    await expectMissedCall("not-accepted");
  });

  it("1 pressed but the caller had already gone → MISSED, with no leftover 'accepted' record", async () => {
    await callComesIn();
    await officePicksUp();
    await officePresses("1");
    await callEnds("canceled");
    await expectMissedCall("canceled");
  });

  it("Twilio retrying the end-of-call webhook doesn't make a second lead or text", async () => {
    await callComesIn();
    await callEnds("no-answer");
    await callEnds("no-answer");
    await expectMissedCall("no-answer");
  });

  it("classification: only 'completed' after a press of 1 is answered", () => {
    expect(classifyDial("completed", true)).toEqual({ answered: true });
    expect(classifyDial("completed", false)).toEqual({ answered: false, reason: "not-accepted" });
    for (const s of ["no-answer", "busy", "failed", "canceled", undefined]) expect(classifyDial(s, true).answered).toBe(false);
  });
});

describe("in production the screening webhooks are signature-checked too", () => {
  const TOKEN = "tok";
  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SMS_PROVIDER", "twilio");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
    vi.stubEnv("TWILIO_AUTH_TOKEN", TOKEN);
  });

  it("a forged 'pressed 1' is refused and recorded nowhere", async () => {
    const res = await officePresses("1");
    expect(res.status).toBe(403);
    expect(calls()).toHaveLength(0);
  });

  it("a genuine signed press of 1 is accepted", async () => {
    const path = `/api/twilio/voice/screen-result?org=${ORG_ID}`;
    const params = { CallSid: LEG, ParentCallSid: CALL, From: CALLER, To: OFFICE, Digits: "1" };
    const sig = twilio.getExpectedTwilioSignature(TOKEN, `${BASE}${path}`, params);
    const res = await screenResult(post(path, params, { "x-twilio-signature": sig }));
    expect(res.status).toBe(200);
    expect(calls()).toEqual([expect.objectContaining({ call_sid: CALL, dial_status: "accepted", missed: false })]);
  });
});
