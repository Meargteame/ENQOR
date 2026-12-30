/** Win-back texts: only people who said yes, a few a day, and every answer lands somewhere sensible. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
let failWith: Error | null = null;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("@/lib/integrations/sms", async (orig) => {
  const real = await orig<typeof import("@/lib/integrations/sms")>();
  return { ...real, sendSms: async (o: Parameters<typeof real.sendSms>[0]) => { if (failWith) throw failWith; return real.sendSms(o); } };
});

import { ProviderError } from "@/lib/integrations/sms";
import { STARTERS, bodyProblem, isPlainNo, isPlainYes, mayTextNow, nextWinbackTime, shouldPause, smsParts, winbackText } from "@/lib/winback-rules";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { captureEnquiry, handleInboundSms, loadLead, loadOrg, eraseLead } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { audience, notServedFor, sendWinbacks, setCampaign, startCampaign, winbackUndelivered } from "@/lib/workflows/winback";

const NOW = new Date("2026-12-02T16:00:00Z"); // Wed 10:00 in Chicago
const BODY = "Hi {{first_name}}, {{company}} here. Time for your yearly tune-up. Reply YES and we'll call you.";
const org = () => loadOrg("org-1");
const go = async (over: Partial<Parameters<typeof startCampaign>[2]> = {}) => startCampaign(await org(), { id: "owner", name: "Sam Rivera" }, { name: "Tune-up", body: BODY, months: 0, perDay: 25, registered: true, ...over });
const phone = (i: number) => `+1512555${String(1000 + i)}`;
const person = (i: number, over: Record<string, unknown> = {}) => {
  const row = db.insertRow("customers", { id: `c${String(i).padStart(3, "0")}`, org_id: "org-1", name: `Dana ${i}`, phone: phone(i), last_service_on: "2025-03-01", marketing_ok_at: "2026-01-01T00:00:00Z", marketing_ok_source: "old.csv", ...over });
  db.rows("customers").push(row);
  return row;
};
const texts = () => db.rows("winback_texts");
const out = () => db.rows("messages").filter((m) => /tune-up/.test(m.body) && m.direction === "outbound");
const campaign = () => db.rows("winback_campaigns")[0];
const later = (min: number) => vi.setSystemTime(new Date(Date.now() + min * 60_000));
const minutes = async (n: number) => { for (let i = 0; i < n; i++) { await sendWinbacks(Date.now() + 1000); later(1); } };
const say = async (from: string, body: string, sid = `SM${Math.random()}`) => handleInboundSms(await org(), { from, to: "+15125550199", body, sid });
const drain = async () => { for (let i = 0; i < 10 && (await runDueJobs(50)).processed; i++); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  failWith = null;
  db = new FakeDb();
  db.rows("organizations").push(db.insertRow("organizations", { id: "org-1", name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: "+15125550199", office_phone: "+15125550100", public_key: "pk" }));
  db.rows("memberships").push(db.insertRow("memberships", { org_id: "org-1", user_id: "owner", role: "owner", full_name: "Sam Rivera", phone: "+15125550001", email: "owner@rivera.test" }));
});
afterEach(() => { vi.useRealTimers(); });

describe("the words", () => {
  it("always say who it is and how to stop", () => {
    expect(winbackText(BODY, "Rivera", "dana whitfield")).toBe("Hi Dana, Rivera here. Time for your yearly tune-up. Reply YES and we'll call you. Reply STOP to opt out.");
    expect(winbackText("Time for a tune-up", "Rivera", null)).toBe("Rivera: Time for a tune-up. Reply STOP to opt out.");
    expect(winbackText("Hi {{first_name}}, tune-up time. Reply STOP to opt out.", "Rivera", null)).toBe("Rivera: Hi there, tune-up time. Reply STOP to opt out.");
    expect(winbackText("Hi {{first_name}}, Rivera here", "Rivera", "bit.ly/x Dana")).not.toContain("bit.ly");
  });
  it("refuse what can't be filled in, and count what Twilio charges", () => {
    expect(bodyProblem("hi")).toBeTruthy();
    expect(bodyProblem("Hi {{last_name}}, time for a tune-up")).toContain("Only");
    expect(bodyProblem("x".repeat(301))).toContain("300");
    expect(bodyProblem(BODY)).toBeNull();
    for (const s of STARTERS) expect(smsParts(winbackText(s.body, "Rivera Heating & Air", "Christopher")), s.name).toBe(1);
    expect([smsParts("a".repeat(160)), smsParts("a".repeat(161)), smsParts(`${"a".repeat(69)}é`), smsParts("a".repeat(70) + "🔥")]).toEqual([1, 2, 1, 2]);
  });
  it("read plain answers, and leave the rest to a person", () => {
    for (const t of ["No thanks!", "not interested", "I’m good, thanks", "Wrong number"]) expect(isPlainNo(t), t).toBe(true);
    for (const t of ["No heat", "no, but my AC is leaking", "not until March, call me then"]) expect(isPlainNo(t), t).toBe(false);
    expect([isPlainYes("YES"), isPlainYes("Yes please!"), isPlainYes("yes, the furnace is dead")]).toEqual([true, true, false]);
  });
});

describe("when they go out", () => {
  const s = DEFAULT_SETTINGS;
  const wide = { businessHours: Object.fromEntries(["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((d) => [d, [["00:00", "23:59"]]])) as unknown as typeof s.businessHours, quietHours: { start: "00:00", end: "00:00" } };
  const at = (iso: string) => new Date(iso);
  it("only in opening hours", () => {
    expect(mayTextNow(at("2026-12-02T16:00:00Z"), "America/Chicago", s)).toBe(true);
    expect(mayTextNow(at("2026-12-02T14:30:00Z"), "America/Chicago", s)).toBe(false); // open from 8, but not before 9
    expect(mayTextNow(at("2026-12-02T23:30:00Z"), "America/Chicago", s)).toBe(false);
    expect(nextWinbackTime(at("2026-12-05T20:00:00Z"), "America/Chicago", s)!.toISOString()).toBe("2026-12-07T15:00:00.000Z"); // Saturday afternoon → Monday 9 am
  });
  it("never on a Sunday, before 9 or after 8, even for a business that never closes", () => {
    expect(mayTextNow(at("2026-12-06T18:00:00Z"), "America/Chicago", wide)).toBe(false);
    expect(mayTextNow(at("2026-12-02T14:00:00Z"), "America/Chicago", wide)).toBe(false);
    expect(mayTextNow(at("2026-12-03T02:30:00Z"), "America/Chicago", wide)).toBe(false);
    expect(mayTextNow(at("2026-12-03T01:30:00Z"), "America/Chicago", wide)).toBe(true);
  });
  it("say so when the hours leave no time", () => {
    expect(nextWinbackTime(NOW, "America/Chicago", { ...s, businessHours: { ...s.businessHours, mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] } })).toBeNull();
  });
});

describe("who gets one", () => {
  it("leaves out everyone it should, and says why", async () => {
    person(1);
    person(2, { marketing_ok_at: null });
    person(3); db.rows("opt_outs").push({ org_id: "org-1", phone: phone(3), channel: "sms" });
    person(4); db.rows("leads").push(db.insertRow("leads", { org_id: "org-1", phone: phone(4) }));
    person(5); db.rows("appointments").push(db.insertRow("appointments", { org_id: "org-1", customer_id: "c005", starts_at: "2027-01-10T15:00:00Z" }));
    person(6); db.rows("winback_texts").push(db.insertRow("winback_texts", { org_id: "org-1", phone: phone(6), status: "sent", sent_at: "2026-11-20T15:00:00Z" }));
    person(7, { phone: "+15125550001" });
    person(8, { phone: phone(1) });
    person(9, { phone: null });
    db.rows("customers").push(db.insertRow("customers", { org_id: "org-2", phone: phone(50), marketing_ok_at: "2026-01-01T00:00:00Z" }));
    const a = await audience("org-1");
    expect(a.agreed).toBe(8);
    expect(a.people.map((p) => p.id)).toEqual(["c001"]);
    expect(a.leftOut.reduce((n, l) => n + l.count, 0)).toBe(7);
    expect(a.leftOut.map((l) => l.why)).toContain("asked not to be texted");
  });
  it("counts jobs done in ENQOR as the last service, and keeps unknown dates out of the timed choices", async () => {
    person(1);
    person(2, { last_service_on: null });
    person(3); db.rows("appointments").push(db.insertRow("appointments", { org_id: "org-1", customer_id: "c003", status: "completed", starts_at: "2026-10-01T15:00:00Z" }));
    const { people } = await audience("org-1");
    expect([0, 6, 12, 24].map((m) => notServedFor(people, m).length)).toEqual([3, 1, 1, 0]);
  });
});

describe("starting", () => {
  it("needs the registration box, live texting, someone to text, and no other open campaign", async () => {
    await expect(go()).rejects.toThrow("Nobody can be texted");
    person(1);
    await expect(go({ registered: false })).rejects.toThrow("registration covers marketing");
    await expect(go({ perDay: 5000 })).rejects.toThrow("how many a day");
    await expect(go({ body: "Hi {{x}}, time for a tune-up" })).rejects.toThrow("Only");
    db.rows("organizations")[0].settings = { texting: { live: false } };
    await expect(go()).rejects.toThrow("isn't approved");
    db.rows("organizations")[0].settings = {};
    expect(await go()).toMatchObject({ total: 1 });
    expect(texts()[0]).toMatchObject({ consent_at: "2026-01-01T00:00:00Z", consent_source: "old.csv", status: "pending" });
    await expect(go()).rejects.toThrow("still open");
  });
});

describe("sending", () => {
  it("drips, stops at the daily number, carries on the next day and finishes", async () => {
    for (let i = 0; i < 30; i++) person(i);
    await go();
    await sendWinbacks();
    expect(out()).toHaveLength(1);
    await minutes(40);
    expect(out()).toHaveLength(25);
    vi.setSystemTime(new Date("2026-12-03T15:00:00Z"));
    await minutes(10);
    expect(out()).toHaveLength(30);
    expect(new Set(out().map((m) => m.to_addr)).size).toBe(30);
    expect(campaign().status).toBe("done");
    expect(out()[0]).toMatchObject({ lead_id: null, automated: true, from_addr: "+15125550199" });
    expect(out()[0].body).toMatch(/^Hi Dana, Rivera Heating & Air here\..*Reply STOP to opt out\.$/);
  });
  it("two runs at once don't text anyone twice", async () => {
    for (let i = 0; i < 10; i++) person(i);
    await go({ perDay: 200 });
    await Promise.all([sendWinbacks(), sendWinbacks(), sendWinbacks()]);
    const to = out().map((m) => m.to_addr);
    expect(new Set(to).size).toBe(to.length);
  });
  it("holds while paused, stopped, on emergency stop, with texting off, and at night", async () => {
    for (let i = 0; i < 5; i++) person(i);
    const { id } = await go();
    await setCampaign("org-1", id, "paused"); await minutes(2);
    await setCampaign("org-1", id, "sending");
    db.rows("organizations")[0].automation_paused = true; await minutes(2);
    db.rows("organizations")[0].automation_paused = false;
    db.rows("organizations")[0].settings = { texting: { live: false } }; await minutes(2);
    db.rows("organizations")[0].settings = {};
    vi.setSystemTime(new Date("2026-12-03T03:00:00Z")); await minutes(2);
    expect(out()).toHaveLength(0);
    vi.setSystemTime(new Date("2026-12-03T16:00:00Z")); await minutes(1);
    expect(out()).toHaveLength(1);
    await setCampaign("org-1", id, "stopped"); await minutes(3);
    expect(out()).toHaveLength(1);
    expect(texts().filter((t) => t.status === "skipped")).toHaveLength(4);
    expect(await setCampaign("org-1", id, "sending")).toBeNull();
    expect(await setCampaign("org-2", id, "stopped")).toBeNull();
  });
  it("checks each person again just before their text", async () => {
    for (let i = 0; i < 6; i++) person(i);
    await go({ perDay: 200 });
    db.rows("opt_outs").push({ org_id: "org-1", phone: phone(0), channel: "sms" });
    db.rows("customers")[1].marketing_ok_at = null;
    db.rows("customers")[2].phone = phone(99);
    await captureEnquiry(await org(), { phone: phone(3), message: "No heat", source: "web_form" });
    db.tables.customers = db.rows("customers").filter((c) => c.id !== "c004");
    await minutes(4);
    expect(out().map((m) => m.to_addr)).toEqual([phone(5)]);
    expect(texts().filter((t) => t.status === "skipped")).toHaveLength(5);
  });
  it("never retries a text whose fate is unknown", async () => {
    person(1);
    await go();
    Object.assign(texts()[0], { status: "sending", claimed_at: new Date(Date.now() - 11 * 60_000).toISOString() });
    await minutes(3);
    expect(out()).toHaveLength(0);
    expect(texts()[0].status).toBe("failed");
    expect(campaign().status).toBe("done");
  });
  it("waits out a Twilio hiccup, then pauses and tells the team once", async () => {
    for (let i = 0; i < 3; i++) person(i);
    await go();
    failWith = new ProviderError("Twilio 20500 down", true);
    await minutes(2);
    expect(campaign().status).toBe("sending");
    failWith = null;
    await minutes(1);
    expect(out()).toHaveLength(1);
    failWith = new ProviderError("Twilio 20500 down", true);
    await minutes(30);
    expect(campaign()).toMatchObject({ status: "paused", pause_reason: "Twilio 20500 down" });
    expect(db.rows("alerts").filter((a) => a.kind === "winback_paused")).toHaveLength(1);
  });
  it("a landline is counted, not raised; an unregistered number pauses everything", async () => {
    for (let i = 0; i < 12; i++) person(i);
    await go();
    await minutes(8);
    const sid = (i: number) => out()[i].provider_id as string;
    expect(await winbackUndelivered("org-1", sid(0), "Twilio 30006")).toBe(true);
    expect(await winbackUndelivered("org-1", "SM-other", "Twilio 30006")).toBe(false);
    expect(await winbackUndelivered("org-2", sid(1), "Twilio 30006")).toBe(false);
    expect(campaign().status).toBe("sending");
    expect(db.rows("alerts")).toHaveLength(0);
    await winbackUndelivered("org-1", sid(1), "Twilio 30034");
    expect(campaign().status).toBe("paused");
    expect(db.rows("alerts")).toHaveLength(1);
  });
  it("pauses when half of the last texts bounce, not for a few", () => {
    const r = (f: number, ok: number, code = 30003) => [...Array(f).fill({ status: "failed", reason: `Twilio ${code}` }), ...Array(ok).fill({ status: "sent", reason: null })];
    expect([shouldPause(r(4, 0)), shouldPause(r(5, 5)), shouldPause(r(5, 15)), shouldPause(r(3, 17, 30007)), shouldPause(r(1, 19, 30034))]).toEqual([false, true, false, true, true]);
  });
});

describe("answers", () => {
  beforeEach(async () => { person(1); await go(); await minutes(1); });

  it("YES becomes a lead that shows the text it answers, with no extra questions", async () => {
    db.rows("organizations")[0].settings = { intake: { enabled: true }, booking: { enabled: true } };
    const { reply } = await say(phone(1), "Yes please");
    await drain();
    expect(reply).toBeNull();
    expect(db.rows("leads")).toHaveLength(1);
    expect(db.rows("leads")[0]).toMatchObject({ name: "Dana 1", customer_id: "c001" });
    const e = db.rows("lead_events").find((x) => x.type === "winback_answered")!;
    expect(e.data).toMatchObject({ name: "Tune-up" });
    expect(e.data.text).toBe(out()[0].body);
    expect(texts()[0].answer).toBe("reply");
    expect(db.rows("messages").some((m) => m.audience === "customer" && /someone will call you/.test(m.body))).toBe(true);
    expect(db.rows("messages").some((m) => m.audience === "staff" && m.channel === "sms")).toBe(true);
  });
  it("a real problem still gets the usual questions and the gas safety line", async () => {
    db.rows("organizations")[0].settings = { intake: { enabled: true } };
    expect((await say(phone(1), "Yes, my AC is leaking")).reply).toContain("What address");
  });
  it("gas is never treated as an answer to an offer", async () => {
    expect((await say(phone(1), "yes and I smell gas")).reply).toContain("911");
  });
  it("no thanks is counted and nobody is bothered; their yes stays", async () => {
    expect((await say(phone(1), "No thanks")).reply).toBeNull();
    await drain();
    expect(db.rows("leads")).toHaveLength(0);
    expect(texts()[0].answer).toBe("no");
    expect(db.rows("customers")[0].marketing_ok_at).toBeTruthy();
  });
  it("a wrong number loses its yes", async () => {
    await say(phone(1), "Wrong number");
    expect(db.rows("customers")[0].marketing_ok_at).toBeNull();
  });
  it("STOP ends it for good: START later doesn't bring marketing back", async () => {
    await say(phone(1), "STOP");
    expect(texts()[0].answer).toBe("stop");
    expect(db.rows("opt_outs")).toHaveLength(1);
    await say(phone(1), "START");
    expect(db.rows("opt_outs")).toHaveLength(0);
    expect((await audience("org-1")).agreed).toBe(0);
  });
  it("someone who wasn't texted, or answers weeks later, is a normal enquiry", async () => {
    await say(phone(7), "No thanks");
    expect(db.rows("leads")).toHaveLength(1);
    later(31 * 24 * 60);
    await say(phone(1), "no");
    expect(db.rows("leads")).toHaveLength(2);
    expect(texts()[0].answer ?? null).toBeNull();
  });
  it("deleting their lead also deletes the texts they were sent", async () => {
    await say(phone(1), "Yes");
    await eraseLead((await loadLead(db.rows("leads")[0].id))!);
    expect(out()).toHaveLength(0);
  });
});
