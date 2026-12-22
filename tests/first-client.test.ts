/**
 * The seven things to fix before a first client goes live, driven through the real webhooks, engine
 * and job runner on the in-memory database:
 *   1. a customer who rings the texting number back reaches a person
 *   2. an urgent voicemail (or repeat enquiry) starts the 10-minute clock
 *   3. calls have a backup when ENQOR or its database is down (address handling: byo-twilio.test.ts)
 *   4. nobody is told a text was sent when it wasn't
 *   5. plain-language opt-outs, 6. urgent words
 *   7. a teammate's reply to an alert isn't a customer
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, type Row } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { POST as voice } from "@/app/api/twilio/voice/route";
import { POST as dialStatus } from "@/app/api/twilio/voice/dial-status/route";
import { POST as screenResult } from "@/app/api/twilio/voice/screen-result/route";
import { POST as voicemail } from "@/app/api/twilio/voice/voicemail/route";
import { POST as sms } from "@/app/api/twilio/sms/route";
import { POST as smsStatus } from "@/app/api/twilio/status/route";
import { captureEnquiry, loadOrg } from "@/lib/workflows/engine";
import { deliveryProblem, runDueJobs } from "@/lib/workflows/runner";
import { backupTwiml, backupUrlFor, backupUrlProblem } from "@/lib/integrations/twilio-account";
import { guessServiceType, isBareStopKeyword, isOnlyStopRequest, parseOptOut, urgentReason } from "@/lib/workflows/rules";
import { DEFAULT_SETTINGS } from "@/lib/settings";

const BASE = "http://localhost:3000";
const ORG_ID = "org-1";
const ENQOR_NUMBER = "+15125550199";
const OFFICE = "+15125550100";
const OWNER_MOBILE = "+15125550001";
const TECH_MOBILE = "+15125550002";
const CALLER = "+15125550142";
const WED_10AM = new Date("2026-12-02T16:00:00Z"); // Wed 10:00 America/Chicago

const req = (path: string, params: Record<string, string>) =>
  new Request(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params).toString() });
const call = async (sid: string, extra: Record<string, string> = {}) =>
  (await voice(req("/api/twilio/voice", { CallSid: sid, From: CALLER, To: ENQOR_NUMBER, ...extra }))).text();
const callEnds = async (sid: string, DialCallStatus: string, extra: Record<string, string> = {}) =>
  (await dialStatus(req("/api/twilio/voice/dial-status", { CallSid: sid, From: CALLER, To: ENQOR_NUMBER, DialCallStatus, ...extra }))).text();
let n = 0;
const text = async (Body: string, From = CALLER, MessageSid = `SM${++n}`) => (await sms(req("/api/twilio/sms", { From, To: ENQOR_NUMBER, Body, MessageSid }))).text();

async function drain() {
  for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break;
}
const later = (minutes: number) => vi.setSystemTime(new Date(Date.now() + minutes * 60_000));
const org = () => db.rows("organizations")[0];
const leads = () => db.rows("leads").filter((l) => l.phone === CALLER);
const events = (type: string) => db.rows("lead_events").filter((e) => e.type === type);
const textsTo = (to: string) => db.rows("messages").filter((m) => m.direction === "outbound" && m.channel === "sms" && m.to_addr === to);
const staffTexts = () => textsTo(OWNER_MOBILE).map((m) => m.body as string);
const pendingClock = () => db.rows("jobs").filter((j) => j.kind === "sla_check" && j.status === "pending");
const addMember = (row: Row) => db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG_ID, ...row }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WED_10AM);
  vi.stubEnv("SMS_PROVIDER", "simulated");
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("VOICE_BACKUP_URL", undefined);
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  db = new FakeDb();
  db.rows("organizations").push(
    db.insertRow("organizations", { id: ORG_ID, name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: ENQOR_NUMBER, office_phone: OFFICE, public_key: "pk_test", settings: {} }),
  );
  addMember({ user_id: "owner", role: "owner", full_name: "Dana", phone: OWNER_MOBILE, email: "owner@rivera.test" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("1. ringing the texting number back (keep-your-number mode)", () => {
  /** A missed call forwarded from the office, texted back. */
  async function missedAndTexted() {
    await call("CA-first", { ForwardedFrom: OFFICE });
    await drain();
    expect(textsTo(CALLER)).toHaveLength(1);
    later(5);
  }
  beforeEach(() => {
    org().settings = { calls: { mode: "forwarded" } };
  });

  it("rings the owner's mobile with the press-1 screen, never the office", async () => {
    await missedAndTexted();
    const xml = await call("CA-back");
    expect(xml).toContain(`>${OWNER_MOBILE}</Number>`);
    expect(xml).toContain("/api/twilio/voice/screen?org=org-1");
    expect(xml).not.toContain(OFFICE);
    expect(db.rows("calls").find((c) => c.call_sid === "CA-back")).toMatchObject({ dial_status: "ringing", missed: false });
  });

  it("rings the mobile chosen in Settings instead", async () => {
    org().settings = { calls: { mode: "forwarded", callbackPhone: TECH_MOBILE } };
    await missedAndTexted();
    expect(await call("CA-back")).toContain(`>${TECH_MOBILE}</Number>`);
  });

  it("answered: the lead counts as reached, so the clock and follow-ups stop", async () => {
    await missedAndTexted();
    await call("CA-back");
    await screenResult(req("/api/twilio/voice/screen-result?org=org-1", { Digits: "1", ParentCallSid: "CA-back", From: CALLER, To: OWNER_MOBILE }));
    expect(await callEnds("CA-back", "completed", { DialCallDuration: "80" })).toContain("<Hangup/>");
    expect(leads()).toHaveLength(1);
    expect(leads()[0]).toMatchObject({ status: "contacted" });
    expect(leads()[0].first_human_contact_at).toBeTruthy();
    expect(pendingClock()).toHaveLength(0);
    expect(events("contact_attempt")[0]).toMatchObject({ actor_user_id: "owner", data: { outcome: "reached" } });
    expect(db.rows("calls").find((c) => c.call_sid === "CA-back")).toMatchObject({ missed: false, dial_status: "completed" });
  });

  it("not answered: the caller can leave a message, and isn't promised a second text", async () => {
    await missedAndTexted();
    await call("CA-back");
    const xml = await callEnds("CA-back", "no-answer");
    expect(xml).toContain("<Record");
    expect(xml).toContain("will call you back as soon as possible");
    expect(xml).not.toContain("text you");
    await drain();
    expect(leads()).toHaveLength(1);
    expect(textsTo(CALLER)).toHaveLength(1);
    expect(staffTexts().filter((b) => b.startsWith("Missed call from"))).toHaveLength(2);
  });

  it("a forwarded call, or a caller we never texted, goes to voicemail as before", async () => {
    expect(await call("CA-new")).not.toContain("<Dial");
    await drain();
    later(5);
    expect(await call("CA-fwd", { ForwardedFrom: OFFICE })).not.toContain("<Dial");
  });

  it("a text from more than two weeks ago, or one that never arrived, doesn't count", async () => {
    await missedAndTexted();
    textsTo(CALLER)[0].status = "undelivered";
    expect(await call("CA-b1")).not.toContain("<Dial");
    textsTo(CALLER)[0].status = "delivered";
    textsTo(CALLER)[0].created_at = new Date(Date.now() - 15 * 86_400_000).toISOString();
    expect(await call("CA-b2")).not.toContain("<Dial");
  });

  it("can't loop: a mobile that forwards back to ENQOR is rung once", async () => {
    await missedAndTexted();
    expect(await call("CA-back")).toContain("<Dial");
    expect(await call("CA-round-again")).not.toContain("<Dial"); // the mobile's phone company sent it back
  });

  it("never picks the office or the ENQOR number, and can be switched off", async () => {
    await missedAndTexted();
    db.rows("memberships")[0].phone = OFFICE;
    expect(await call("CA-b1")).not.toContain("<Dial");
    addMember({ user_id: "admin", role: "admin", phone: TECH_MOBILE });
    expect(await call("CA-b2")).toContain(TECH_MOBILE);
    later(5);
    org().settings = { calls: { mode: "forwarded", callbackRing: false } };
    expect(await call("CA-b3")).not.toContain("<Dial");
  });
});

describe("2. urgent after the fact starts the 10-minute clock", () => {
  const recorded = { From: CALLER, To: ENQOR_NUMBER, CallSid: "CA-vm", RecordingUrl: `https://api.twilio.com/2010-04-01/Accounts/AC${"a".repeat(32)}/Recordings/RE${"b".repeat(32)}` };
  async function leaveVoicemail(words: string) {
    await callEnds("CA-vm", "no-answer");
    await drain();
    await voicemail(req("/api/twilio/voice/voicemail", { ...recorded, RecordingDuration: "24" }));
    await voicemail(req("/api/twilio/voice/voicemail", { ...recorded, TranscriptionText: words, TranscriptionStatus: "completed" }));
  }

  it("an urgent voicemail: due in 10 minutes, chased then, and the alert says URGENT", async () => {
    await leaveVoicemail("Our furnace died and the kids are freezing");
    expect(leads()[0].urgency).toBe("emergency");
    expect(pendingClock()).toHaveLength(1);
    expect(Date.parse(pendingClock()[0].run_at) - Date.now()).toBe(10 * 60_000);
    later(2);
    await drain();
    expect(staffTexts().some((b) => /^URGENT Voicemail from .*furnace died/.test(b))).toBe(true);
    later(9);
    await drain();
    expect(staffTexts().some((b) => b.startsWith("Not contacted yet"))).toBe(true);
  });

  it("an ordinary voicemail leaves the normal clock alone", async () => {
    await leaveVoicemail("Please call me about a tune-up");
    expect(leads()[0].urgency).toBe("normal");
    expect(Date.parse(pendingClock()[0].run_at) - WED_10AM.getTime()).toBe(15 * 60_000);
  });

  it("someone already reached isn't put back on the clock", async () => {
    await callEnds("CA-vm", "no-answer");
    Object.assign(leads()[0], { status: "contacted", first_human_contact_at: new Date().toISOString() });
    db.rows("jobs").forEach((j) => j.kind === "sla_check" && (j.status = "cancelled"));
    await leaveVoicemail("no heat again");
    expect(leads()[0].urgency).toBe("emergency");
    expect(pendingClock()).toHaveLength(0);
  });

  it("a second web form that turns urgent does the same", async () => {
    const o = await loadOrg(ORG_ID);
    await captureEnquiry(o, { phone: CALLER, message: "Quote for a new thermostat", source: "web_form" });
    await captureEnquiry(o, { phone: CALLER, message: "Now the heater stopped working", source: "web_form" });
    expect(leads()).toHaveLength(1);
    expect(events("flagged_urgent")[0].data).toEqual({ word: "heater stopped", channel: "web_form" });
    expect(pendingClock().map((j) => Date.parse(j.run_at) - Date.now())).toEqual([10 * 60_000]);
  });
});

describe("3. when ENQOR's database is down", () => {
  const breakTable = (table: string) => {
    const real = db.from.bind(db);
    db.from = ((t: string) => {
      if (t !== table) return real(t);
      const q: unknown = new Proxy({}, { get: (_, k) => (k === "then" ? (ok: (v: unknown) => void) => ok({ data: null, error: { message: "connection refused" } }) : () => q) });
      return q;
    }) as typeof db.from;
  };

  it("a call fails instead of hearing 'not configured', so Twilio uses the backup", async () => {
    breakTable("organizations");
    await expect(call("CA-down")).rejects.toThrow(/Could not look up/);
  });

  it("a number that really isn't on ENQOR still gets the 'not configured' message", async () => {
    expect(await call("CA-x", { To: "+15125559999" })).toContain("not configured");
  });

  it("failing to read the business's own Twilio connection also fails the call", async () => {
    vi.stubEnv("SMS_PROVIDER", "twilio");
    breakTable("integration_credentials");
    const signed = req("/api/twilio/voice", { AccountSid: `AC${"a".repeat(32)}`, CallSid: "CA-y", From: CALLER, To: ENQOR_NUMBER });
    signed.headers.set("x-twilio-signature", "anything");
    await expect(voice(signed)).rejects.toThrow(/Could not look up Twilio accounts/);
  });

  it("the backup rings the office, or the mobile when the office forwards to ENQOR", () => {
    const o = { name: "Rivera Heating & Air", officePhone: OFFICE, mobile: OWNER_MOBILE };
    expect(backupTwiml({ ...o, mode: "ring_office" })).toContain(`<Dial timeout="25">${OFFICE}</Dial><Say>Sorry, Rivera Heating &amp; Air can't take your call`);
    expect(backupTwiml({ ...o, mode: "forwarded" })).toContain(`>${OWNER_MOBILE}</Dial>`);
    expect(backupTwiml({ ...o, mode: "forwarded" })).not.toContain(OFFICE);
    expect(backupTwiml({ ...o, mode: "forwarded", mobile: null })).not.toContain("<Dial");
  });

  it("the backup address must be https and not on ENQOR itself; each business can have its own", () => {
    vi.stubEnv("PUBLIC_BASE_URL", "https://www.enqor.site");
    expect(backupUrlProblem("https://handler.twilio.com/twiml/EH123")).toBeNull();
    expect(backupUrlProblem("http://handler.twilio.com/twiml/EH123")).toMatch(/https/);
    expect(backupUrlProblem("https://enqor.site/backup")).toMatch(/can't be on ENQOR/);
    expect(backupUrlProblem("call the office")).toMatch(/full https/);
    expect(backupUrlFor({})).toBeNull();
    vi.stubEnv("VOICE_BACKUP_URL", "https://backup.example/all");
    expect(backupUrlFor({})).toBe("https://backup.example/all");
    expect(backupUrlFor({ calls: { mode: "forwarded", voicemail: true, backupUrl: "https://backup.example/one" } })).toBe("https://backup.example/one");
  });
});

describe("4. only say a text was sent when it was", () => {
  it("before texting is approved, neither the caller nor the team is told about a text", async () => {
    org().settings = { texting: { live: false } };
    const xml = await callEnds("CA-1", "no-answer");
    expect(xml).toContain("Sorry we missed your call. Rivera Heating &amp; Air will call you back as soon as possible. Or leave a message");
    expect(xml).not.toContain("text you");
    await drain();
    const alert = db.rows("messages").find((m) => m.audience === "staff" && /^Missed call from/.test(m.body))!;
    expect(alert.body).toContain("No text-back: texting isn't approved for your number yet.");
    expect(alert.body).not.toContain("Text-back sent");
  });

  it("with no office phone: 'We'll text you right back' only when that's true", async () => {
    org().office_phone = null;
    expect(await call("CA-1")).toContain("We'll text you right back.");
    expect(await call("CA-2")).toContain("We will call you back as soon as possible.");
  });

  it("opted out, or the emergency stop is on: no promise of a text", async () => {
    await text("STOP");
    expect(await callEnds("CA-1", "no-answer")).not.toContain("text you");
    db.tables.opt_outs = [];
    org().automation_paused = true;
    expect(await callEnds("CA-2", "no-answer", { From: "+15125550143" })).not.toContain("text you");
  });

  it("a hidden number is asked to leave its number, since nobody can text or call it back", async () => {
    const xml = await callEnds("CA-1", "no-answer", { From: "anonymous" });
    expect(xml).toContain("Your number was hidden");
    expect(xml).toContain("Please leave your name and number after the beep.");
  });

  it("a text that bounces (a landline) tells the team once to call instead", async () => {
    await callEnds("CA-1", "no-answer");
    await drain();
    Object.assign(textsTo(CALLER)[0], { provider_id: "SM-out" });
    const report = () => smsStatus(req("/api/twilio/status", { MessageSid: "SM-out", MessageStatus: "undelivered", ErrorCode: "30006" }));
    await report();
    await report();
    await drain();
    const told = staffTexts().filter((b) => b.includes("wasn't delivered"));
    expect(told).toHaveLength(1);
    expect(told[0]).toContain("that number can't get texts, it's probably a landline. Call them instead: (512) 555-0142");
  });

  it("a bounced staff alert doesn't set off another one", async () => {
    await callEnds("CA-1", "no-answer");
    await drain();
    Object.assign(textsTo(OWNER_MOBILE)[0], { provider_id: "SM-staff" });
    const before = db.rows("jobs").length;
    await smsStatus(req("/api/twilio/status", { MessageSid: "SM-staff", MessageStatus: "failed", ErrorCode: "30003" }));
    expect(db.rows("jobs")).toHaveLength(before);
  });

  it("unknown delivery errors keep Twilio's code", () => {
    expect(deliveryProblem("Twilio 39999")).toBe("the phone company refused it (Twilio 39999)");
    expect(deliveryProblem(null)).toBe("the phone company refused it");
  });
});

describe("5. asking not to be texted, in their own words", () => {
  it.each([
    "please stop", "Stop please", "STOP STOP", "stop it", "ok stop now", "no more texts", "take me off your list", "take me off the list", "opt me out",
    "I want to opt out", "wrong number, stop", "Stop! Not interested", "remove me", "remove me from this", "remove me today", "remove me from your list, I don't need a visit",
    "take me off your maintenance reminders", "Don’t text me",
  ])("%j opts out", (s) => expect(parseOptOut(s)).toBe("stop"));

  it.each([
    "can you remove me from the 10am and put me at 2", "please remove me from the list for the maintenance plan", "take me off the schedule tomorrow", "remove me from the schedule, text me later",
    "Stop, don't send the tech today", "please stop by tomorrow", "can you stop by at 3?", "make the noise stop please", "I need to cancel my visit",
  ])("%j is about the job", (s) => expect(parseOptOut(s)).toBeNull());

  it("'please stop' isn't a keyword Twilio answers, so ENQOR confirms it, without making a lead", async () => {
    expect(isBareStopKeyword("please stop")).toBe(false);
    expect(isOnlyStopRequest("please stop")).toBe(true);
    expect(await text("please stop")).toContain("you've been unsubscribed");
    await drain();
    expect(db.rows("opt_outs")).toHaveLength(1);
    expect(leads()).toHaveLength(0);
    expect(staffTexts()).toHaveLength(0);
  });

  it("on an open lead the team still hears about it", async () => {
    await callEnds("CA-1", "no-answer");
    await drain();
    await text("wrong number, stop");
    await drain();
    expect(leads()[0].automation).toBe("stopped");
    expect(staffTexts().some((b) => b.includes('asked not to be texted: "wrong number, stop"'))).toBe(true);
  });
});

describe("6. urgent words", () => {
  const urgent = (s: string) => urgentReason(s, DEFAULT_SETTINGS.emergencyKeywords);
  it.each([
    "gas leak", "smells like gas in here", "CO detector going off", "my furnace died", "URGENT", "urgent please call", "heater stopped working",
    "furnace won’t turn on", "AC is down", "the heat went out", "furnace is not working", "boiler gave out",
  ])("%j is urgent", (s) => expect(urgent(s)).not.toBeNull());

  it.each([
    "nothing urgent", "not too urgent", "furnace is not broken, just loud", "replace my old furnace", "AC tune up", "is the furnace out of warranty?", "we have a furnace downstairs",
  ])("%j isn't", (s) => {
    expect(urgent(s)).toBeNull();
    expect(["no_heat", "no_cool"]).not.toContain(guessServiceType(s));
  });

  it("the same words are urgent in a reply, not only in a first message", async () => {
    await text("Hi, can I get a quote?");
    await text("Actually my furnace died");
    expect(leads()[0].urgency).toBe("emergency");
  });
});

describe("7. a teammate texting the ENQOR number", () => {
  it("a reply to an alert becomes a team note on that lead, not a new customer", async () => {
    await callEnds("CA-1", "no-answer");
    await drain();
    const [customer] = leads();
    const xml = await text("On it, calling now", OWNER_MOBILE, "SM-team");
    await text("On it, calling now", OWNER_MOBILE, "SM-team"); // Twilio's retry
    await drain();
    expect(db.rows("leads")).toHaveLength(1);
    expect(events("note")).toEqual([expect.objectContaining({ lead_id: customer.id, actor: "user", actor_user_id: "owner", data: { note: "On it, calling now", via: "sms" } })]);
    expect(xml).toContain("saved as a team note on (512) 555-0142");
    expect(xml).toContain("The customer hasn't seen it");
    expect(textsTo(OWNER_MOBILE).some((m) => /thanks for contacting/i.test(m.body))).toBe(false);
  });

  it("isn't quoted later as the customer's reply", async () => {
    await callEnds("CA-1", "no-answer");
    await drain();
    await text("My AC is loud");
    later(1);
    await text("leave it with me", OWNER_MOBILE);
    await drain();
    expect(staffTexts().find((b) => b.includes("replied:"))).toContain('replied: "My AC is loud"');
  });

  it("with no recent alert it shows up in the app instead of getting lost", async () => {
    expect(await text("is this thing on?", OWNER_MOBILE)).toContain("this number is for customers");
    expect(db.rows("leads")).toHaveLength(0);
    expect(db.rows("alerts")).toEqual([expect.objectContaining({ kind: "staff_text", message: 'Dana texted the ENQOR number: "is this thing on?"' })]);
  });

  it("STOP moves their alerts to email and tells the team; it isn't a customer opt-out. START undoes it", async () => {
    await text("STOP", OWNER_MOBILE);
    expect(db.rows("opt_outs")).toHaveLength(0);
    expect(db.rows("memberships")[0]).toMatchObject({ notify_sms: false, notify_email: true });
    expect(db.rows("alerts")[0]).toMatchObject({ kind: "staff_opted_out" });
    await text("START", OWNER_MOBILE);
    expect(db.rows("memberships")[0].notify_sms).toBe(true);
  });

  it("another business's teammate is an ordinary customer here", async () => {
    addMember({ org_id: "org-2", user_id: "x", role: "owner", phone: CALLER });
    await text("My AC is broken");
    expect(leads()).toHaveLength(1);
  });
});
