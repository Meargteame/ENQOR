/** The customer's quote page: private link, one clear answer, and never an old price. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, type Row } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { POST } from "@/app/api/quote/route";
import { exactPrice, quotePageState } from "@/lib/quote-page-rules";
import { acceptQuote, declineQuote, expireQuotes, loadLead, loadOrg, saveQuote } from "@/lib/workflows/engine";
import { checkCanSend, deliverQuote, quoteByToken } from "@/lib/workflows/quote-page";
import { runDueJobs } from "@/lib/workflows/runner";
import type { Quote } from "@/lib/types";

const OPTIONS = [{ label: "Good", amount: 6900 }, { label: "Better", amount: 8900.5, note: "10-year warranty" }];
let ip = 0;
const post = async (body: Row) => {
  const res = await POST(new Request("https://www.enqor.site/api/quote", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": `203.0.113.${++ip % 250}` }, body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};
const org = () => loadOrg("org-1");
const lead = async () => (await loadLead("lead-1"))!;
const quote = (i = 0) => db.rows("quotes")[i] as unknown as Quote;
const token = (i = 0) => quote(i).link_token!;
const draft = async (options = OPTIONS) => saveQuote(await org(), await lead(), "owner", { title: "Furnace replacement", options, send: false, details: "Includes removal" });
const send = async (by: "sms" | "email" = "sms", options = OPTIONS) => deliverQuote(await org(), "lead-1", (await draft(options)).id, "owner", by, 14);
const accept = (over: Row = {}, i = 0) => post({ action: "accept", token: token(i), option: 1, name: "Dana Whitfield", ...over });
const drain = async () => { for (let i = 0; i < 10 && (await runDueJobs(50)).processed; i++); };
const toCustomer = () => db.rows("messages").filter((m) => m.audience === "customer");
const toTeam = () => db.rows("messages").filter((m) => m.audience === "staff" && m.channel === "sms").map((m) => m.body as string);
const events = (t: string) => db.rows("lead_events").filter((e) => e.type === t);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T16:00:00Z"));
  db = new FakeDb();
  db.rows("organizations").push(db.insertRow("organizations", { id: "org-1", name: "Rivera Heating", timezone: "America/Chicago", sms_number: "+15125550199", public_key: "pk_test_123" }));
  db.rows("memberships").push(db.insertRow("memberships", { org_id: "org-1", user_id: "owner", role: "owner", full_name: "Sam", phone: "+15125550001", email: "owner@rivera.test" }));
  db.rows("leads").push(db.insertRow("leads", { id: "lead-1", org_id: "org-1", name: "dana Whitfield", phone: "+15125550142", email: "dana@example.test", status: "qualified", source: "manual" }));
});
afterEach(() => { vi.useRealTimers(); });

describe("sending the link", () => {
  it("texts it and only then counts the quote as sent", async () => {
    await send();
    expect(toCustomer()).toHaveLength(1);
    expect(toCustomer()[0].body).toContain(`/q/${token()}`);
    expect(toCustomer()[0].body).toMatch(/^Hi Dana, Rivera Heating here\..*STOP/);
    expect(quote()).toMatchObject({ status: "sent", details: "Includes removal", expires_at: "2026-12-16T16:00:00.000Z" });
    expect(await lead()).toMatchObject({ status: "quote_sent", quote_amount: 6900 });
  });
  it("emails it, and puts back a link the template lost", async () => {
    db.rows("organizations")[0].settings = { templates: { quote_link_email_body: "Hello {{first_name}}" } };
    await send("email");
    expect(toCustomer()[0]).toMatchObject({ channel: "email", to_addr: "dana@example.test" });
    expect(toCustomer()[0].body).toContain(`/q/${token()}`);
  });
  it("stays a draft when the customer can't be texted", async () => {
    db.rows("opt_outs").push(db.insertRow("opt_outs", { org_id: "org-1", phone: "+15125550142" }));
    await expect(send()).rejects.toThrow(/opted out/);
    expect(quote().status).toBe("draft");
    expect(toCustomer()).toHaveLength(0);
  });
  it("asks for a price on every option first", async () => {
    const l = await lead();
    expect(() => checkCanSend(l, [{ label: "Good", amount: 100 }, { label: "Best", amount: null }], "sms")).toThrow(/price/);
    expect(() => checkCanSend({ ...l, email: null }, OPTIONS, "email")).toThrow(/email/);
  });
  it("sends the link again without restarting the quote, but not for one that's closed", async () => {
    await send();
    const before = { ...quote() };
    vi.setSystemTime(new Date("2026-12-03T16:00:00Z"));
    await deliverQuote(await org(), "lead-1", quote().id, "owner", "email");
    expect(toCustomer()).toHaveLength(2);
    expect(quote()).toMatchObject({ sent_at: before.sent_at, expires_at: before.expires_at });
    await accept();
    await expect(deliverQuote(await org(), "lead-1", quote().id, "owner", "sms")).rejects.toThrow(/revised/);
  });
});

describe("a quote on a booked lead", () => {
  const booked = () => Object.assign(db.rows("leads")[0], { status: "booked", booked_at: "2026-12-01T16:00:00.000Z", job_value: 89, sms_consent: true });
  const nudges = () => db.rows("jobs").filter((j) => (j.payload as Row).purpose === "quote_followup");

  it("goes out without undoing the booking, and is followed up", async () => {
    booked();
    await send();
    expect(quote().status).toBe("sent");
    expect(await lead()).toMatchObject({ status: "booked", booked_at: "2026-12-01T16:00:00.000Z", quote_amount: 6900 });
    expect(nudges().length).toBeGreaterThan(0);
    vi.setSystemTime(new Date(new Date(nudges()[0].run_at as string).getTime() + 60_000));
    await drain();
    expect(nudges()[0].status).toBe("done");
    expect(toCustomer()).toHaveLength(2);
  });
  it("accepted: the job is worth the new price and nothing more is sent about it", async () => {
    booked();
    await send();
    await accept();
    expect(await lead()).toMatchObject({ status: "booked", job_value: 8900.5 });
    vi.setSystemTime(new Date("2026-12-12T16:00:00Z"));
    await drain();
    expect(toCustomer().filter((m) => /quote/i.test(m.body as string))).toHaveLength(1);
  });
  it("turned down: the booking stays", async () => {
    booked();
    await send();
    await declineQuote(await org(), await lead(), quote(), "price", true, "owner");
    expect(await lead()).toMatchObject({ status: "booked", job_value: 89 });
    expect(nudges().every((j) => j.status !== "pending")).toBe(true);
  });
});

describe("the customer's answer", () => {
  it("accepts: the lead is booked at the exact price, nudges stop and the team hears once", async () => {
    await send();
    expect(await accept()).toEqual({ status: 200, ok: true });
    expect(quote()).toMatchObject({ status: "accepted", chosen_option: 1, accepted_name: "Dana Whitfield" });
    expect(await lead()).toMatchObject({ status: "booked", job_value: 8900.5 });
    expect(events("quote_accepted")[0]).toMatchObject({ actor: "customer", data: { by: "web", name: "Dana Whitfield", amount: 8900.5 } });
    expect(events("status_changed").at(-1)).toMatchObject({ actor: "customer", data: { to: "booked" } });
    await drain();
    expect(toTeam()).toHaveLength(1);
    expect(toTeam()[0]).toContain("accepted your quote online: Furnace replacement, Better at $8,900.50.");
    vi.setSystemTime(new Date("2026-12-12T18:00:00Z"));
    await drain();
    expect(toCustomer()).toHaveLength(1);
  });
  it("counts a button pressed twice once, and keeps the first choice", async () => {
    await send();
    const all = await Promise.all([accept(), accept()]);
    expect(all.every((r) => r.ok)).toBe(true);
    expect(events("quote_accepted")).toHaveLength(1);
    expect(await accept({ option: 0 })).toMatchObject({ status: 409 });
    expect(quote().chosen_option).toBe(1);
  });
  it("says no with a reason and leaves the lead open", async () => {
    await send();
    expect(await post({ action: "decline", token: token(), reason: "price" })).toMatchObject({ ok: true });
    expect(quote()).toMatchObject({ status: "declined", decline_reason: "price" });
    expect((await lead()).status).toBe("quote_sent");
    await drain();
    expect(toTeam()[0]).toContain("said no to your quote online: Furnace replacement. Reason: price.");
    expect(await accept()).toMatchObject({ status: 409 });
  });
  it("won't sell an old price: replaced and expired quotes can't be accepted", async () => {
    await send();
    vi.setSystemTime(new Date("2026-12-03T16:00:00Z"));
    await send("email", [{ label: "Better", amount: 9900 }]);
    expect(await accept({ option: 0 })).toMatchObject({ status: 409, error: expect.stringMatching(/newer/) });
    vi.setSystemTime(new Date("2026-12-17T16:00:01Z")); // a second past its date, before the expiry job has run
    expect(await accept({ option: 0 }, 1)).toMatchObject({ status: 409, error: expect.stringMatching(/expired/) });
    await expireQuotes();
    expect(await accept({ option: 0 }, 1)).toMatchObject({ status: 409 });
    expect((await lead()).status).toBe("quote_sent");
  });
  it("refuses drafts, wrong links, missing names and options that aren't there", async () => {
    await draft();
    expect(await accept()).toMatchObject({ status: 404 });
    expect(await accept({ token: "f".repeat(32) })).toMatchObject({ status: 404 });
    expect(await accept({ token: "nope" })).toMatchObject({ status: 400 });
    await deliverQuote(await org(), "lead-1", quote().id, "owner", "sms");
    expect(await accept({ name: " " })).toMatchObject({ status: 400, error: "Please type your full name." });
    expect(await accept({ option: 2 })).toMatchObject({ status: 400 });
    expect(quote().status).toBe("sent");
  });
  it("lets the team or the customer answer, not both", async () => {
    await send();
    const seen = { ...quote() };
    await accept();
    await expect(declineQuote(await org(), await lead(), seen, "price", true, "owner")).rejects.toThrow(/already closed/);
    await expect(acceptQuote(await org(), await lead(), seen, 0, "owner")).rejects.toThrow(/already closed/);
    expect(quote()).toMatchObject({ status: "accepted", chosen_option: 1 });
  });
});

describe("opening it", () => {
  it("is recorded once, and never for a draft", async () => {
    await draft();
    await post({ action: "view", token: token() });
    expect(quote().viewed_at).toBeNull();
    await deliverQuote(await org(), "lead-1", quote().id, "owner", "sms");
    await post({ action: "view", token: token() });
    await post({ action: "view", token: token() });
    expect(events("quote_viewed")).toHaveLength(1);
    expect((await quoteByToken(token()))?.state).toBe("open");
  });
  it("shows exact prices, and what state each quote is in", () => {
    expect([8900, 8900.5, 0].map(exactPrice)).toEqual(["$8,900", "$8,900.50", "$0"]);
    const q = { status: "sent" as const, sent_at: "2026-12-01", expires_at: "2026-12-31", decline_reason: null };
    const now = new Date("2026-12-05");
    expect(quotePageState(q, [{ status: "draft", sent_at: null }], now)).toBe("open");
    expect(quotePageState(q, [{ status: "declined", sent_at: "2026-12-02" }], now)).toBe("replaced");
    expect(quotePageState({ ...q, status: "accepted" }, [{ status: "sent", sent_at: "2026-12-02" }], now)).toBe("accepted");
  });
});
