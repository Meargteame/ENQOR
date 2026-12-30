/** Maintenance plans: one reminder per tune-up, only the allowed way, and the next date follows the work. */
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
import { addMonths, isDay, nextAfterVisit, nextRenewal, reminderText, yearlyValue } from "@/lib/plan-rules";
import { smsParts } from "@/lib/winback-rules";
import type { Appointment } from "@/lib/types";
import { eraseLead, handleInboundSms, loadLead, loadOrg, setAppointmentStatus } from "@/lib/workflows/engine";
import { bookPlanVisit, endPlan, openPlans, planUndelivered, renewPlan, savePlan, sendPlanReminders, type PlanInput } from "@/lib/workflows/plans";
import { audience } from "@/lib/workflows/winback";
import { runDueJobs } from "@/lib/workflows/runner";

const NOW = new Date("2026-12-02T16:00:00Z"); // Wed 10:00 in Chicago
const org = () => loadOrg("org-1");
const SAM = { id: "owner", name: "Sam Rivera" };
const phone = (i: number) => `+1512555${1000 + i}`;
const person = (i: number, over: Record<string, unknown> = {}) => db.rows("customers").push(db.insertRow("customers", { id: `c${i}`, org_id: "org-1", name: `Dana ${i}`, phone: phone(i), email: `d${i}@example.test`, address: `${i} Oak St`, ...over }));
const plan = async (i: number, over: Partial<PlanInput> = {}) => (await savePlan(await org(), `c${i}`, SAM, { name: "Comfort Club plan", price: 189, billed: "year", visits: 2, started: "2026-06-10", next: "2026-12-10", renews: null, consent: "Signed our agreement", ...over })).plan;
const settings = (s: Record<string, unknown>) => { db.rows("organizations")[0].settings = { plans: { remind: true, leadDays: 14 }, ...s }; };
const out = () => db.rows("messages").filter((m) => m.direction === "outbound" && /tune-up on your/.test(m.body));
const reminders = () => db.rows("plan_reminders");
const row = (i: number) => db.rows("maintenance_plans").find((p) => p.customer_id === `c${i}` && !p.ended_at)!;
const run = () => sendPlanReminders(Date.now() + 1000);
const say = async (i: number, body: string) => handleInboundSms(await org(), { from: phone(i), to: "+15125550199", body, sid: `SM${Math.random()}` });
const drain = async () => { for (let i = 0; i < 10 && (await runDueJobs(50)).processed; i++); };
const at = (iso: string) => vi.setSystemTime(new Date(iso));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  failWith = null;
  db = new FakeDb();
  db.rows("organizations").push(db.insertRow("organizations", { id: "org-1", name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: "+15125550199", office_phone: "+15125550100", public_key: "pk" }));
  db.rows("memberships").push(db.insertRow("memberships", { org_id: "org-1", user_id: "owner", role: "owner", full_name: "Sam Rivera", phone: "+15125550001", email: "owner@rivera.test" }));
  settings({});
});
afterEach(() => { vi.useRealTimers(); });

describe("dates and words", () => {
  it("keeps the season, and ignores an extra visit", () => {
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(nextAfterVisit("2026-04-01", "2026-04-20", 2)).toBe("2026-10-01");
    expect(nextAfterVisit("2026-04-01", "2026-03-10", 2)).toBe("2026-10-01");
    expect(nextAfterVisit("2026-04-01", "2026-11-05", 2)).toBe("2027-04-01");
    expect(nextAfterVisit("2026-10-01", "2026-04-02", 2)).toBeNull();
    expect(nextAfterVisit("2020-01-31", "2026-01-31", 12)).toBe("2026-02-28");
    expect([nextRenewal("2026-12-20", "2026-12-02"), nextRenewal("2024-01-01", "2026-12-02")]).toEqual(["2027-12-20", "2027-12-02"]);
    expect([isDay("2026-02-30"), isDay("2026-02-28"), isDay("nope")]).toEqual([false, true, false]);
  });
  it("fits one text and says how to stop", () => {
    const t = reminderText("Rivera Heating & Air", "Maintenance plan", "christopher bell");
    expect(t).toBe("Hi Christopher, Rivera Heating & Air here. The tune-up on your maintenance plan is due. Reply YES and we'll call to book it. Reply STOP to opt out.");
    expect(smsParts(t)).toBe(1);
    expect([yearlyValue({ price: 189, billed: "year" }), yearlyValue({ price: 15, billed: "month" }), yearlyValue({ price: null, billed: "year" })]).toEqual([189, 180, 0]);
  });
});

describe("the plan itself", () => {
  it("is one per customer, and says who recorded their yes", async () => {
    person(1);
    await plan(1);
    expect(row(1)).toMatchObject({ renews_on: "2027-06-10", texts_ok_source: "Signed our agreement (recorded by Sam Rivera)" });
    const since = row(1).texts_ok_at;
    at("2026-12-03T16:00:00Z");
    await plan(1, { price: 199, consent: row(1).texts_ok_source });
    expect(db.rows("maintenance_plans")).toHaveLength(1);
    expect(row(1)).toMatchObject({ price: 199, texts_ok_at: since });
    await plan(1, { consent: null });
    expect(row(1).texts_ok_at).toBeNull();
  });
  it("refuses what can't be right", async () => {
    person(1);
    person(2, { org_id: "org-2" });
    await expect(plan(1, { name: " " })).rejects.toThrow("name");
    await expect(plan(1, { next: "2026-02-30" })).rejects.toThrow("next tune-up");
    await expect(plan(1, { renews: "2026-01-01" })).rejects.toThrow("renewal");
    await expect(plan(1, { visits: 3 })).rejects.toThrow("how many");
    await expect(plan(2)).rejects.toThrow("not found");
  });
  it("renews once however often it's pressed", async () => {
    person(1);
    const p = await plan(1);
    expect((await renewPlan(await org(), p.id, "2027-06-10"))?.renews_on).toBe("2028-06-10");
    expect(await renewPlan(await org(), p.id, "2027-06-10")).toBeNull();
  });
  it("moves on when the tune-up is done, not when a repair is", async () => {
    person(1);
    const p = await plan(1);
    const lead = await bookPlanVisit(await org(), p.id, SAM);
    const visit = (id: string, kind: string) => { const a = db.insertRow("appointments", { id, org_id: "org-1", lead_id: lead.id, customer_id: "c1", kind, starts_at: "2026-12-08T15:00:00Z", ends_at: "2026-12-08T17:00:00Z" }); db.rows("appointments").push(a); return a as unknown as Appointment; };
    await setAppointmentStatus(visit("a1", "service"), "completed", "owner");
    expect(row(1).next_visit_on).toBe("2026-12-10");
    await setAppointmentStatus(visit("a2", "maintenance"), "completed", "owner");
    expect(row(1)).toMatchObject({ next_visit_on: "2027-06-10", last_visit_on: "2026-12-08" });
    await setAppointmentStatus(visit("a3", "maintenance"), "completed", "owner");
    expect(row(1).next_visit_on).toBe("2027-06-10");
  });
  it("opens one lead to book the visit, without messaging the customer", async () => {
    person(1, { phone: null, email: null });
    person(2);
    const a = await bookPlanVisit(await org(), (await plan(1, { consent: null })).id, SAM);
    expect(a).toMatchObject({ customer_id: "c1", service_type: "maintenance", source: "manual", name: "Dana 1" });
    expect((await bookPlanVisit(await org(), row(1).id, SAM)).id).toBe(a.id);
    const b = await bookPlanVisit(await org(), (await plan(2)).id, SAM);
    expect(b.sms_consent).toBe(true);
    await drain();
    expect(db.rows("customers")).toHaveLength(2);
    expect(db.rows("messages").filter((m) => m.audience === "customer")).toHaveLength(0);
  });
  it("keeps members out of win-back texts and safe from a lead's deletion", async () => {
    person(1, { marketing_ok_at: "2026-01-01T00:00:00Z" });
    person(2, { marketing_ok_at: "2026-01-01T00:00:00Z" });
    const p = await plan(1);
    expect((await audience("org-1")).people.map((x) => x.id)).toEqual(["c2"]);
    const lead = await bookPlanVisit(await org(), p.id, SAM);
    await expect(eraseLead(lead)).rejects.toThrow("maintenance plan");
    await endPlan("org-1", p.id);
    expect((await eraseLead(lead)).customerErased).toBe(true);
  });
});

describe("reminders", () => {
  it("go once, by text with a yes and by email without", async () => {
    [1, 2, 3, 4].forEach((i) => person(i, i === 3 ? { email: null } : {}));
    db.rows("opt_outs").push(db.insertRow("opt_outs", { org_id: "org-1", phone: phone(4) }));
    await plan(1); await plan(2, { consent: null }); await plan(3, { consent: null }); await plan(4);
    expect(await run()).toEqual({ sent: 3 });
    await run();
    expect(out().map((m) => `${m.channel} ${m.to_addr} ${m.lead_id}`).sort()).toEqual(["email d2@example.test null", "email d4@example.test null", `sms ${phone(1)} null`]);
    const mail = out().find((m) => m.channel === "email")!;
    expect(mail).toMatchObject({ subject: "Time for your tune-up: Rivera Heating & Air" });
    expect(mail.body).toContain("(512) 555-0100");
    expect(reminders().find((x) => x.channel === "sms")).toMatchObject({ status: "sent", due_on: "2026-12-10", consent: "Signed our agreement (recorded by Sam Rivera)" });
  });
  it("wait for the owner, opening hours, the date and an approved number", async () => {
    person(1, { email: null });
    await plan(1);
    settings({ plans: {} });
    expect((await run()).sent).toBe(0);
    settings({ texting: { live: false } });
    expect((await run()).sent).toBe(0);
    settings({});
    db.rows("organizations")[0].automation_paused = true;
    expect((await run()).sent).toBe(0);
    db.rows("organizations")[0].automation_paused = false;
    at("2026-12-06T16:00:00Z"); // Sunday
    expect((await run()).sent).toBe(0);
    at("2026-12-03T03:00:00Z"); // 9 pm
    expect((await run()).sent).toBe(0);
    at("2026-11-20T16:00:00Z"); // 20 days early
    expect((await run()).sent).toBe(0);
    at("2026-12-03T16:00:00Z");
    expect((await run()).sent).toBe(1);
  });
  it("skip people with a visit booked, in touch this week, whose plan ran out or ended, or long overdue", async () => {
    [1, 2, 3, 4, 5].forEach((i) => person(i));
    for (const i of [1, 2, 4]) await plan(i);
    await plan(3, { started: "2025-06-10", renews: "2026-11-30" });
    await plan(5, { next: "2026-08-01" });
    db.rows("appointments").push(db.insertRow("appointments", { org_id: "org-1", lead_id: "x", customer_id: "c1", kind: "maintenance", starts_at: "2026-12-09T15:00:00Z", ends_at: "2026-12-09T17:00:00Z" }));
    db.rows("leads").push(db.insertRow("leads", { org_id: "org-1", customer_id: "c2" }));
    await endPlan("org-1", row(4).id);
    expect((await run()).sent).toBe(0);
    expect((await openPlans("org-1")).find((p) => p.customer_id === "c1")?.visit).toBe("2026-12-09T15:00:00Z");
  });
  it("aren't repeated when the date is nudged, but the next tune-up gets its own", async () => {
    person(1);
    await plan(1);
    await run();
    await plan(1, { next: "2026-12-14", consent: row(1).texts_ok_source });
    expect((await run()).sent).toBe(0);
    at("2027-06-02T16:00:00Z");
    await plan(1, { next: "2027-06-10", consent: row(1).texts_ok_source });
    expect((await run()).sent).toBe(1);
  });
  it("try again when Twilio is down, and give up on a bad number", async () => {
    person(1); person(2);
    await plan(1); await plan(2);
    failWith = new ProviderError("Twilio 503", true);
    await run();
    expect(reminders().map((r) => r.status)).toEqual(["retry"]);
    failWith = null;
    expect((await run()).sent).toBe(2);
    expect(reminders()).toHaveLength(2);
    await planUndelivered("org-1", reminders()[0].provider_id, "Twilio 30006");
    expect(reminders()[0]).toMatchObject({ status: "failed", reason: "Twilio 30006" });
    await run();
    expect(out()).toHaveLength(2);
  });
  it("are never doubled when a run dies halfway", async () => {
    person(1);
    const p = await plan(1);
    db.rows("plan_reminders").push(db.insertRow("plan_reminders", { org_id: "org-1", plan_id: p.id, customer_id: "c1", due_on: "2026-12-10", channel: "sms", to_addr: phone(1), claimed_at: "2026-12-02T15:00:00Z" }));
    expect((await run()).sent).toBe(0);
    expect(reminders()[0]).toMatchObject({ status: "failed" });
  });
});

describe("answers", () => {
  const sent = async () => { person(1); await plan(1); await run(); };
  it("a yes becomes a tune-up lead that shows what it answers", async () => {
    await sent();
    await say(1, "Yes please");
    const [lead] = db.rows("leads");
    expect(lead).toMatchObject({ customer_id: "c1", name: "Dana 1", service_type: "maintenance", address: "1 Oak St" });
    expect(db.rows("lead_events").find((e) => e.type === "plan_answered")?.data.text).toBe(out()[0].body);
    expect(reminders()[0].answer).toBe("reply");
  });
  it("a no is noted and creates nothing; an emergency is still one", async () => {
    await sent();
    expect(await say(1, "not now thanks")).toEqual({ reply: null });
    expect(db.rows("leads")).toHaveLength(0);
    expect(reminders()[0].answer).toBe("no");
    await say(1, "we have no heat");
    expect(db.rows("leads")[0]).toMatchObject({ urgency: "emergency", service_type: "no_heat" });
  });
  it("STOP means the next one goes by email", async () => {
    await sent();
    await say(1, "STOP");
    expect(reminders()[0].answer).toBe("stop");
    at("2027-06-02T16:00:00Z");
    db.rows("leads").forEach((l) => Object.assign(l, { created_at: "2026-12-02T16:00:00Z", last_inbound_at: null }));
    await plan(1, { next: "2027-06-10", consent: row(1).texts_ok_source });
    await run();
    expect(out().map((m) => m.channel)).toEqual(["sms", "email"]);
  });
  it("on an open enquiry it stays there", async () => {
    await sent();
    db.rows("leads").push(db.insertRow("leads", { id: "l1", org_id: "org-1", customer_id: "c1", phone: phone(1), created_at: "2026-11-10T00:00:00Z" }));
    await say(1, "yes");
    expect(db.rows("leads")).toHaveLength(1);
    expect(db.rows("lead_events").some((e) => e.type === "plan_answered" && e.lead_id === "l1")).toBe(true);
    expect((await loadLead("l1"))!.last_inbound_at).toBeTruthy();
  });
});
