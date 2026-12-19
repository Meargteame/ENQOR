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

describe("a call is never lost (FIX-LIST B-6, B-11)", () => {
  const sweep = async () => (await import("@/lib/workflows/engine")).sweepUnfinishedCalls(5);
  const minutesLater = (m: number) => {
    for (const c of calls()) c.created_at = new Date(Date.now() - m * 60_000).toISOString();
  };

  it("the call is noted as ringing the moment it comes in", async () => {
    await callComesIn();
    expect(calls()).toEqual([expect.objectContaining({ call_sid: CALL, dial_status: "ringing", missed: false, from_number: CALLER })]);
  });

  it("if Twilio's end-of-call request never arrives, the runner records it as missed", async () => {
    await callComesIn();
    await officePicksUp();
    await officePresses("");
    // ...and /dial-status never comes.
    expect(await sweep()).toBe(0); // too soon: the call may still be ringing
    minutesLater(6);
    expect(await sweep()).toBe(1);
    await expectMissedCall("no-status-callback");
    expect(await sweep()).toBe(0); // only once
  });

  it("an accepted call whose end never arrives is not turned into a missed call", async () => {
    await callComesIn();
    await officePicksUp();
    await officePresses("1");
    expect(calls()[0].dial_status).toBe("accepted");
    minutesLater(30);
    expect(await sweep()).toBe(0);
    expect(leads()).toHaveLength(0);
  });

  it("the normal flow still works on top of the ringing row: answered", async () => {
    await callComesIn();
    await officePicksUp();
    await officePresses("1");
    await callEnds("completed", "95");
    await drain();
    expect(calls()).toEqual([expect.objectContaining({ dial_status: "completed", missed: false, duration_s: 95 })]);
    expect(leads()).toHaveLength(0);
  });

  it("the normal flow still works on top of the ringing row: missed", async () => {
    await callComesIn();
    await callEnds("no-answer");
    await expectMissedCall("no-answer");
  });

  it("a failure part way through is finished by Twilio's retry instead of being skipped", async () => {
    await callComesIn();
    const realFrom = db.from.bind(db);
    let failTasks = true;
    db.from = ((t: string) => {
      if (t === "tasks" && failTasks) {
        failTasks = false;
        throw new Error("db blip");
      }
      return realFrom(t);
    }) as typeof db.from;
    await expect(callEnds("no-answer")).rejects.toThrow("db blip");
    expect(calls()[0].lead_id ?? null).toBeNull();
    await callEnds("no-answer"); // Twilio's retry
    await expectMissedCall("no-answer");
    // One alert (sent by text and by email), not two.
    expect(staffAlerts().filter((m) => /Missed call from/.test(m.body) && m.channel === "sms")).toHaveLength(1);
  });

  it("a duplicate delivery after success is still ignored", async () => {
    await callComesIn();
    await callEnds("busy");
    await callEnds("busy");
    await expectMissedCall("busy");
  });
});

describe("withheld numbers and the text-back line (FIX-LIST B-5, B-8)", () => {
  const withheldCall = (sid: string, from: string) =>
    dialStatus(post("/api/twilio/voice/dial-status", { CallSid: sid, From: from, To: ENQOR_NUMBER, DialCallStatus: "no-answer" }));

  it("each withheld call gets its own lead, no text is sent, and the team is told why", async () => {
    await withheldCall("CA-w1", "+266696687");
    await withheldCall("CA-w2", "Anonymous");
    await drain();
    const missed = db.rows("leads").filter((l) => l.source === "missed_call");
    expect(missed).toHaveLength(2);
    expect(missed.every((l) => l.phone === null)).toBe(true);
    expect(db.rows("messages").filter((m) => m.audience === "customer" && m.direction === "outbound")).toHaveLength(0);
    const alerts = staffAlerts().filter((m) => m.channel === "sms").map((m) => m.body);
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toMatch(/^Missed call from a withheld number\. No text-back: their number was withheld\./);
  });

  it("says no text-back was sent when the caller had opted out", async () => {
    db.rows("opt_outs").push(db.insertRow("opt_outs", { org_id: ORG_ID, phone: CALLER, channel: "sms" }));
    await callComesIn();
    await callEnds("no-answer");
    await drain();
    expect(textsToCaller()).toHaveLength(0);
    expect(staffAlerts().find((m) => m.channel === "sms")?.body).toMatch(/No text-back: they opted out of texts\./);
  });

  it("still says 'Text-back sent.' when it was", async () => {
    await callComesIn();
    await callEnds("no-answer");
    await drain();
    expect(staffAlerts().find((m) => m.channel === "sms")?.body).toMatch(/\. Text-back sent\. Call them back/);
  });
});
