/** The booking page: only open times, one visit per person, and texts only with a ticked box. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, type Row } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { POST } from "@/app/api/book/route";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { findOpenSlots } from "@/lib/workflows/booking";
import { slotDays } from "@/lib/workflows/booking-rules";
import { loadOrg } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";

const TZ = "America/Chicago";
const TEN = { starts_at: "2026-12-03T16:00:00.000Z", ends_at: "2026-12-03T18:00:00.000Z" }; // Thu 10-12 in Chicago
const DANA = { name: "Dana Whitfield", phone: "(512) 555-0142", address: "12 Oak St, Austin 78701", service_type: "repair", message: "AC is noisy" };
let ip = 0;
const book = async (over: Row = {}, from = `203.0.113.${++ip}`) => {
  const res = await POST(new Request("https://www.enqor.site/api/book", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": from }, body: JSON.stringify({ key: "pk_test_123", ...TEN, ...DANA, ...over }) }));
  return { status: res.status, ...(await res.json()) };
};
const settings = (booking: Row = {}, more: Row = {}) => { db.rows("organizations")[0].settings = { booking: { ...DEFAULT_SETTINGS.booking, online: true, ...booking }, ...more }; };
const drain = async () => { for (let i = 0; i < 10 && (await runDueJobs(50)).processed; i++); };
const toCustomer = () => db.rows("messages").filter((m) => m.audience === "customer");
const toTeam = () => db.rows("messages").filter((m) => m.audience === "staff" && m.channel === "sms").map((m) => m.body as string);
const visits = () => db.rows("appointments");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T16:00:00Z")); // Wed 10:00 in Chicago
  db = new FakeDb();
  db.rows("organizations").push(db.insertRow("organizations", { id: "org-1", name: "Rivera Heating", timezone: TZ, sms_number: "+15125550199", office_phone: "+15125550100", public_key: "pk_test_123" }));
  db.rows("memberships").push(db.insertRow("memberships", { org_id: "org-1", user_id: "owner", role: "owner", full_name: "Sam", phone: "+15125550001", email: "owner@rivera.test" }));
  settings();
});
afterEach(() => { vi.useRealTimers(); });

describe("booking a visit", () => {
  it("puts it on the schedule, books the lead and tells the team once", async () => {
    expect(await book({ sms_consent: true, consent_text: "I agree" })).toMatchObject({ ok: true, result: "booked", texts: true, emailed: false });
    expect(visits()[0]).toMatchObject({ kind: "service", starts_at: TEN.starts_at, ends_at: TEN.ends_at, status: "scheduled", note: "Booked online" });
    expect(db.rows("leads")[0]).toMatchObject({ status: "booked", source: "web_form", address: DANA.address, sms_consent: true });
    await drain();
    expect(toTeam()).toHaveLength(1);
    expect(toTeam()[0]).toContain("Booked online");
    expect(toTeam()[0]).toContain("12 Oak St");
    expect(toCustomer()).toHaveLength(1);
    expect(toCustomer()[0].body).toMatch(/Thu, Dec 3/);
  });
  it("texts nobody who didn't tick the box, and emails them instead", async () => {
    expect(await book({ email: "dana@example.test" })).toMatchObject({ result: "booked", texts: false, emailed: true });
    vi.setSystemTime(new Date("2026-12-02T23:00:00Z"));
    await drain();
    expect(toCustomer().map((m) => m.channel)).toEqual(["email"]);
    expect(toCustomer()[0].body).toContain("(512) 555-0100");
  });
  it("counts the button pressed twice as one visit", async () => {
    await book();
    expect(await book()).toMatchObject({ ok: true, result: "booked" });
    expect(visits()).toHaveLength(1);
  });
  it("offers what's left when the time has gone", async () => {
    await book();
    const r = await book({ phone: "(512) 555-0143", name: "Marcus" });
    expect(r).toMatchObject({ status: 409, ok: false });
    expect(r.days[0].slots.some((s: Row) => s.startsAt === TEN.starts_at)).toBe(false);
    expect(db.rows("leads")).toHaveLength(1);
    settings({ perWindow: 2 });
    expect(await book({ phone: "(512) 555-0143", name: "Marcus" })).toMatchObject({ result: "booked" });
  });
  it("never takes two people at once for the last place", async () => {
    const all = await Promise.all([1, 2, 3, 4].map((i) => book({ phone: `(512) 555-010${i}`, name: `P${i}` })));
    expect(all.filter((r) => r.result === "booked")).toHaveLength(1);
    expect(visits()).toHaveLength(1);
  });
  it("sends someone with a visit already to a person, without saying why", async () => {
    await book();
    const r = await book({ starts_at: "2026-12-04T16:00:00.000Z", ends_at: "2026-12-04T18:00:00.000Z" });
    expect(r).toEqual({ status: 200, ok: true, result: "callback" });
    expect(visits()).toHaveLength(1);
  });
  it("keeps the address they typed when the lead has another", async () => {
    db.rows("leads").push(db.insertRow("leads", { org_id: "org-1", phone: "+15125550142", address: "9 Elm St" }));
    await book();
    expect(db.rows("leads")).toHaveLength(1);
    expect(visits()[0].note).toBe("Booked online. Address they gave: 12 Oak St, Austin 78701");
  });
  it("leaves the callback clock running for no heat", async () => {
    await book({ service_type: "no_heat", message: "furnace is dead" });
    expect(visits()).toHaveLength(1);
    expect(db.rows("leads")[0]).toMatchObject({ urgency: "emergency", status: "new" });
    expect(db.rows("jobs").some((j) => j.kind === "sla_check" && j.status === "pending")).toBe(true);
  });
});

describe("what it refuses", () => {
  it("a visit for gas: the team hears about it and the page gives the safety line", async () => {
    const r = await book({ message: "I smell gas near the furnace" });
    expect(r).toMatchObject({ ok: true, result: "danger" });
    expect(r.advice).toContain("911");
    expect(visits()).toHaveLength(0);
    expect(db.rows("leads")[0].urgency).toBe("emergency");
  });
  it("times that aren't offered", async () => {
    for (const t of [{ starts_at: "2026-12-05T16:00:00.000Z", ends_at: "2026-12-05T18:00:00.000Z" }, { starts_at: "2026-12-03T16:30:00.000Z", ends_at: "2026-12-03T18:00:00.000Z" }, { starts_at: "2026-12-02T16:00:00.000Z", ends_at: "2026-12-02T18:00:00.000Z" }, { ...TEN, ends_at: "2026-12-03T22:00:00.000Z" }]) {
      expect((await book(t)).status).toBe(409);
    }
    expect(db.rows("leads")).toHaveLength(0);
  });
  it("missing or wrong details, foreign numbers and bots", async () => {
    expect((await book({ name: " " })).error).toContain("name");
    expect((await book({ address: "" })).error).toContain("address");
    expect((await book({ phone: "123" })).error).toContain("phone");
    expect((await book({ phone: "+44 7700 900123" })).error).toContain("US or Canadian");
    expect((await book({ email: "nope" })).error).toContain("email");
    expect((await book({ website: "spam" })).ok).toBe(true);
    expect((await book({ key: "pk_other_123" })).status).toBe(404);
    expect(db.rows("leads")).toHaveLength(0);
  });
  it("everything while it's off, and too many from one place", async () => {
    settings({ online: false });
    expect(await book()).toMatchObject({ status: 409, days: [] });
    settings({ perWindow: 50 });
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await book({ phone: `(512) 555-01${20 + i}` }, "198.51.100.7")).status);
    expect(codes.filter((c) => c === 429)).toHaveLength(2);
  });
});

it("groups open times by the business's own day", async () => {
  const days = slotDays(await findOpenSlots(await loadOrg("org-1")), TZ);
  expect(days.map((d) => d.date).slice(0, 4)).toEqual(["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"]);
  expect(days[1]).toMatchObject({ weekday: "Thu", short: "Dec 3", long: "Thursday, December 3" });
  expect(days[1].slots.map((s) => s.label)).toEqual(["8–10 AM", "10 AM–12 PM", "12–2 PM", "2–4 PM"]);
});
