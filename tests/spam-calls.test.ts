/**
 * Spam callers: blocked numbers are refused and ignored, unknown callers can be asked to press a key,
 * and a real customer is never lost without a trace.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { POST as voice } from "@/app/api/twilio/voice/route";
import { POST as key } from "@/app/api/twilio/voice/key/route";
import { handleInboundSms, loadOrg, recordMissedCall, sweepUnfinishedCalls } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { blockLead, blockNumber, isBlocked, mustPressKey, restoreCall, stoppedCalls, unblockNumber } from "@/lib/workflows/spam-calls";
import type { Lead } from "@/lib/types";

const BASE = "http://localhost:3000";
const ENQOR = "+15125550199";
const OFFICE = "+15125550100";
const SPAM = "+15125550142";
const me = "owner";

const post = (path: string, p: Record<string, string>) =>
  new Request(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(p).toString() });
const ring = async (from = SPAM, extra: Record<string, string> = {}, sid = "CA1") => (await voice(post("/api/twilio/voice", { CallSid: sid, From: from, To: ENQOR, ...extra }))).text();
const press = async (digits: string, via = "", from = SPAM) => (await key(post(`/api/twilio/voice/key${via}`, { CallSid: "CA1", From: from, To: ENQOR, Digits: digits }))).text();
const org = () => loadOrg("o1");
const settings = (calls: object) => Object.assign(db.rows("organizations")[0], { settings: { calls } });
const text = async (body: string, sid = "SM1") => handleInboundSms(await org(), { from: SPAM, to: ENQOR, body, sid });
const drain = async () => { for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break; };
const add = (t: string, r: object) => { const row = db.insertRow(t, r as never); db.rows(t).push(row); return row; };
const out = () => db.rows("messages").filter((m) => m.direction === "outbound");

beforeEach(() => {
  vi.stubEnv("SMS_PROVIDER", "simulated");
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  db = new FakeDb();
  add("organizations", { id: "o1", name: "Rivera Heating & Air", sms_number: ENQOR, office_phone: OFFICE });
  add("memberships", { org_id: "o1", user_id: me, role: "owner", phone: "+15125550001", email: "owner@rivera.test" });
});
afterEach(() => vi.unstubAllEnvs());

describe("blocked numbers", () => {
  it("refuses the call without ringing, and keeps only a record of it", async () => {
    await blockNumber(await org(), "(512) 555-0142", me);
    expect(await ring()).toContain('<Reject reason="rejected"/>');
    await sweepUnfinishedCalls(-1);
    await drain();
    expect(db.rows("calls")).toMatchObject([{ dial_status: "blocked", missed: false, lead_id: null }]);
    expect(db.rows("leads")).toHaveLength(0);
    expect(out()).toHaveLength(0);
    expect(await ring("+15125550143", {}, "CA2")).toContain("<Dial"); // everyone else still rings
  });

  it("ignores their texts, but STOP counts and gas always gets through", async () => {
    await blockNumber(await org(), SPAM, me);
    expect(await text("Grow your HVAC business today")).toEqual({ reply: null });
    expect(await text("We get you leads. Please stop texting me if not interested", "SM2")).toEqual({ reply: null });
    await drain();
    expect(db.rows("leads")).toHaveLength(0);
    expect(out()).toHaveLength(0);
    expect(db.rows("opt_outs")).toHaveLength(1);
    db.tables.opt_outs = [];
    expect((await text("I smell gas in the basement", "SM3")).reply).toMatch(/leave the home now and call 911/);
    expect(db.rows("leads")).toHaveLength(1);
  });

  it("blocks from a lead: open leads close as spam and nothing more goes out", async () => {
    const { lead } = await recordMissedCall(await org(), { callSid: "CA9", from: SPAM, to: ENQOR, dialStatus: "no-answer" });
    await blockLead(await org(), lead as Lead, me);
    await drain();
    expect(db.rows("leads")[0]).toMatchObject({ status: "lost", lost_reason: "spam" });
    expect(out().filter((m) => m.to_addr === SPAM)).toHaveLength(0);
    expect(db.rows("tasks").every((t) => t.done_at)).toBe(true);
    expect(await isBlocked("o1", SPAM)).toBe(true);
    expect(await unblockNumber("o1", SPAM)).toBe(true);
    expect(await isBlocked("o1", SPAM)).toBe(false);
  });

  it("won't block someone with booked work, a teammate or the business's own lines", async () => {
    const booked = add("leads", { org_id: "o1", phone: SPAM, status: "booked" });
    const open = add("leads", { org_id: "o1", phone: SPAM });
    await expect(blockLead(await org(), open as Lead, me)).rejects.toThrow(/booked job/);
    booked.status = "lost";
    add("appointments", { org_id: "o1", lead_id: open.id, starts_at: new Date(Date.now() + 864e5).toISOString(), ends_at: new Date(Date.now() + 9e7).toISOString() });
    await expect(blockLead(await org(), open as Lead, me)).rejects.toThrow(/booked job/);
    await expect(blockNumber(await org(), OFFICE, me)).rejects.toThrow(/your own/);
    await expect(blockNumber(await org(), "+15125550001", me)).rejects.toThrow(/on your team/);
    await expect(blockNumber(await org(), "anonymous", me)).rejects.toThrow(/area code/);
    expect(db.rows("blocked_numbers")).toHaveLength(0);
  });

  it("lets the call in when the list can't be read", async () => {
    await blockNumber(await org(), SPAM, me);
    const from = db.from.bind(db);
    vi.spyOn(db, "from").mockImplementation((t) => {
      if (t === "blocked_numbers") throw new Error("down");
      return from(t);
    });
    expect(await ring()).toContain("<Dial");
  });

  it("turns a stopped call into a lead once, unblocked and without a late text", async () => {
    await blockNumber(await org(), SPAM, me);
    await ring();
    const [call] = await stoppedCalls("o1");
    const lead = await restoreCall(await org(), call.id);
    expect(await restoreCall(await org(), call.id)).toBeNull();
    await drain();
    expect(lead).toMatchObject({ phone: SPAM, source: "missed_call" });
    expect(db.rows("leads")).toHaveLength(1);
    expect(db.rows("tasks")).toHaveLength(1);
    expect(await stoppedCalls("o1")).toHaveLength(0);
    expect(await isBlocked("o1", SPAM)).toBe(false);
    expect(out().filter((m) => m.to_addr === SPAM)).toHaveLength(0);
    const alert = out().find((m) => m.audience === "staff")!.body;
    expect(alert).toContain("didn't text them");
    expect(alert).not.toContain("Text-back sent");
  });
});

describe("press a key", () => {
  it("is off unless turned on, and skips people the business knows", async () => {
    expect(await ring()).toContain("<Dial");
    settings({ keyCheck: true });
    expect(await mustPressKey(await org(), SPAM)).toBe(true);
    expect(await mustPressKey(await org(), "anonymous")).toBe(true);
    expect(await mustPressKey(await org(), "+15125550001")).toBe(false); // teammate
    const c = add("customers", { org_id: "o1", phone: SPAM });
    expect(await mustPressKey(await org(), SPAM)).toBe(false);
    c.phone = null;
    add("leads", { org_id: "o2", phone: SPAM }); // another business's lead
    expect(await mustPressKey(await org(), SPAM)).toBe(true);
    add("leads", { org_id: "o1", phone: SPAM });
    expect(await mustPressKey(await org(), SPAM)).toBe(false);
  });

  it("asks first, counts # as a key, and rings the office after any key", async () => {
    settings({ keyCheck: true });
    const xml = await ring();
    expect(xml).toContain("Thanks for calling Rivera Heating &amp; Air. To continue, press any key on your phone.");
    expect(xml).toContain('finishOnKey=""');
    expect(xml).toContain('actionOnEmptyResult="true"');
    expect(xml).not.toContain("<Dial");
    expect(await press("#")).toContain(OFFICE);
  });

  it("stops a caller who stays on in silence: no lead, no text, still listed", async () => {
    settings({ keyCheck: true });
    await ring();
    expect(await press("")).toContain("<Hangup/>");
    await sweepUnfinishedCalls(-1);
    await drain();
    expect(db.rows("leads")).toHaveLength(0);
    expect(out()).toHaveLength(0);
    expect(await stoppedCalls("o1")).toMatchObject([{ from_number: SPAM, dial_status: "no-key" }]);
  });

  it("treats a caller who hangs up as a missed call", async () => {
    settings({ keyCheck: true });
    await ring();
    await sweepUnfinishedCalls(-1);
    await drain();
    expect(db.rows("leads")).toMatchObject([{ phone: SPAM, source: "missed_call" }]);
    expect(out().filter((m) => m.to_addr === SPAM)).toHaveLength(1);
  });

  it("never rings the office with a call the office forwarded", async () => {
    settings({ keyCheck: true });
    expect(await ring(SPAM, { ForwardedFrom: OFFICE })).toContain("/key?via=office");
    const xml = await press("5", "?via=office");
    expect(xml).not.toContain("<Dial");
    expect(db.rows("calls")[0]).toMatchObject({ missed: true, dial_status: "forwarded-back" });
  });
});
