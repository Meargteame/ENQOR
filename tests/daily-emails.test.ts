import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailProblem, followUpEmail, greetedName, logBody, loggedSubject, nextGoal, planDay, repliesUrl, startingGoal } from "@/lib/sales/daily";
import { BOUNCED, MAX_GOAL, OPTED_OUT, digestText, gmailUrl, historyLine, type Company, type Stage } from "@/lib/sales/model";
import type { Prepared } from "@/lib/sales/outreach";
import { FakeDb } from "./fake-db";

const h = vi.hoisted(() => ({ db: null as unknown, jar: new Map<string, string>(), mx: vi.fn(), operator: true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (h.jar.has(k) ? { value: h.jar.get(k) } : undefined), set: (k: string, v: string) => { if (v) h.jar.set(k, v); else h.jar.delete(k); } }) }));
vi.mock("@/lib/ops", () => ({ requireOperator: async () => { if (!h.operator) throw new Error("404"); return { id: "1", email: "op@enqor.test" }; }, isOperator: () => h.operator, operatorEmails: () => [] }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ email: "op@enqor.test" }) }));
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => h.db }));
vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => [{ address: "93.184.216.34" }]), resolveMx: h.mx }));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (n: number, stage: Stage, more: Partial<Company> = {}): Company => ({
  id: uuid(n), name: `Air ${n}`, stage, owner_name: null, email: `a${n}@air${n}.test`, phone: null, website: null, city: "Tulsa", state: "OK", reviews: null, crm: null, source: null,
  next_date: null, price: null, tags: null, notes: null, lost_reason: null, paid_since: null, pilot_start: null, pilot_end: null, baseline_missed: null,
  job_value: null, result: null, setup: {}, org_id: null, place_id: null, created_at: "2026-12-20T10:00:00Z", updated_at: "2026-12-23T10:00:00Z", ...more,
});
const me = { your_name: "Sam Sender", address: "1 Main St, Austin, TX 78701", timezone: "UTC" };
const BODY = `Hi Dan,\n\nWhen someone calls after 5 and nobody can pick up, what happens to that call?\n\nSam Sender\nENQOR\n1 Main St, Austin, TX 78701\nThis is a sales email. If you'd rather not hear from me, reply "no thanks" and I won't email again.`;

let db: FakeDb;
let google: Array<{ url: string; init: RequestInit }>;
let answer: () => Response | Promise<Response>;
beforeEach(() => {
  db = new FakeDb();
  h.db = db; h.jar.clear(); h.operator = true;
  h.mx.mockReset().mockResolvedValue([{ exchange: "mx.test", priority: 1 }]);
  db.tables.sales_settings = [{ id: 1, ...me, daily_goal: 20, followup_days: 4 }];
  db.tables.sales_companies = [];
  db.tables.sales_activities = [];
  google = [];
  answer = () => Response.json({ id: "m1" });
  vi.stubEnv("INTEGRATIONS_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("GMAIL_CLIENT_ID", "client"); vi.stubEnv("GMAIL_CLIENT_SECRET", "secret"); vi.stubEnv("PUBLIC_BASE_URL", "https://enqor.test");
  vi.stubGlobal("fetch", vi.fn(async (u: string | URL, init: RequestInit = {}) => {
    const url = u.toString();
    google.push({ url, init });
    if (url === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "at", expires_in: 3600 });
    if (url.startsWith("https://gmail.googleapis.com/")) return answer();
    return new Response("", { status: 404 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const actions = () => import("@/app/(crm)/crm/send-email");
const connect = async (operator = "op@enqor.test") => { const { seal, GMAIL_COOKIE } = await import("@/lib/sales/gmail"); h.jar.set(GMAIL_COOKIE, seal({ email: "sam@gmail.com", refresh: `r${Math.random()}`, reads: true }, operator)); };
const mails = () => google.filter((g) => g.url.includes("/messages/send")).map((g) => Buffer.from(JSON.parse(String(g.init.body)).raw, "base64url").toString("utf8"));
const company = (n: number) => db.rows("sales_companies").find((c) => c.id === uuid(n))!;
const email = (n: number, more = {}) => ({ id: uuid(n), place_id: null, kind: "email" as const, to: `a${n}@air${n}.test`, subject: "Calls after 5 at Air", body: BODY, ...more });

describe("the day's plan", () => {
  it("puts due follow-ups first and leaves out who answered, opted out or has no email", () => {
    const p = planDay([
      row(1, "emailed", { next_date: "2027-01-08" }), row(2, "emailed", { next_date: "2027-01-05" }), row(3, "emailed", { next_date: "2027-01-20" }),
      row(4, "replied", { next_date: "2027-01-08" }), row(5, "prospect"), row(6, "prospect", { email: null }), row(7, "followed_up", { next_date: "2027-01-07" }),
      row(8, "lost", { lost_reason: OPTED_OUT, email: "no@x.test" }), row(9, "prospect", { email: "NO@x.test" }),
    ], "2027-01-08");
    expect(p.followUps.map((c) => c.name)).toEqual(["Air 2", "Air 1"]);
    expect(p.waiting.map((c) => c.name)).toEqual(["Air 5"]);
    expect(p.quiet.map((c) => c.name)).toEqual(["Air 7"]);
  });
  it("starts at 20, never passes 50, and only suggests more", () => {
    expect([startingGoal(10), startingGoal(35), startingGoal(200)]).toEqual([20, 35, MAX_GOAL]);
    expect([nextGoal(20, 3), nextGoal(20, 7), nextGoal(20, 30), nextGoal(30, 10), nextGoal(30, 14), nextGoal(50, 90)]).toEqual([null, 30, 30, null, 50, null]);
  });
  it("keeps the number between 1 and 50 when it's saved", async () => {
    const { startEmailsAction } = await actions();
    for (const [typed, saved] of [["200", 50], ["30", 30], ["", 20]] as const) {
      const fd = new FormData(); fd.set("daily_goal", typed);
      await expect(startEmailsAction(fd)).rejects.toThrow("redirect /crm/today/emails");
      expect(db.rows("sales_settings")[0].daily_goal).toBe(saved);
    }
  });
  it("shortens a long list in the morning email", () => {
    const late = Array.from({ length: 14 }, (_, i) => ({ name: `Air ${i}`, next_date: "2027-01-01", stage: "emailed" as const }));
    const t = digestText({ today: "2027-01-08", late, dueToday: [], pilotsEnding: [], toContact: 0, dailyGoal: 20, sentYesterday: 0, link: "x" })!.text;
    expect(t).toContain("Air 9"); expect(t).not.toContain("Air 10"); expect(t).toContain("and 4 more");
  });
});

describe("what an email must hold", () => {
  const e = { to: "a@b.test", subject: "Calls", body: BODY };
  it("lets a complete one through", () => expect(emailProblem(e, me)).toBeNull());
  it("stops one without the address, the way to say no, a sender, or with a blank or a broken header", () => {
    expect(emailProblem({ ...e, body: BODY.replace("1 Main St", "2 Other Rd") }, me)).toContain("mailing address");
    expect(emailProblem({ ...e, body: BODY.split("This is a sales email")[0] }, me)).toContain("say no");
    expect(emailProblem(e, { ...me, address: null })).toContain("Settings");
    expect(emailProblem({ ...e, body: `${BODY} {Company}` }, me)).toContain("curly");
    expect(emailProblem({ ...e, subject: "Hi\r\nBcc: x@y.test" }, me)).toContain("subject");
    for (const to of ["a@b", "a@b.test, c@d.test", "a@b.test\nBcc: c@d.test", ""]) expect(emailProblem({ ...e, to }, me)).toContain("address");
  });
  it("writes a follow-up that says what it is and passes the same check", () => {
    const f = followUpEmail(row(1, "emailed", { name: "Hale Heating & Cooling", owner_name: "Dan Hale" }), { at: "2027-01-04T12:00:00Z", subject: "Calls after 5 at Hale" }, me);
    expect(f.subject).toBe("Following up: Calls after 5 at Hale");
    expect(f.subject).not.toMatch(/^re:/i);
    expect(f.body).toMatch(/^Hi Dan,\n\nI wrote to you on January 4 about calls that Hale can't pick up\./);
    // The refund promise reads the same as on /refunds and /pricing.
    expect(f.body).toContain("When a call rings out, who checks that it got a callback? If at least 10 calls from mobiles are missed in your first 30 days of texting and none of those callers replies, I refund your first month.");
    expect(f.body).toContain("Can I show you on a 15-minute video call this week? You can also see how it works here: https://www.enqor.site/#how");
    expect(emailProblem({ to: "a@b.test", ...f }, me)).toBeNull();
    expect(followUpEmail(row(1, "emailed"), null, me).body).toContain("I wrote to you recently");
  });
  it("remembers the subject and the name it greeted", () => {
    expect(loggedSubject({ body: logBody("Calls: after 5", BODY) })).toBe("Calls: after 5");
    expect(loggedSubject({ body: "Template: First email" })).toBeNull();
    expect([greetedName(BODY), greetedName("Hi there,\n\nx"), greetedName("Hello")]).toEqual(["Dan", null, null]);
    expect(decodeURIComponent(repliesUrl("a@b.test", 'Calls "x"', "me@gmail.com"))).toContain('authuser=me@gmail.com#search/in:anywhere -from:me {from:a@b.test subject:"Calls x"}');
    expect(gmailUrl("a@b.test", "s", "b", "me@gmail.com")).toContain("authuser=me%40gmail.com&view=cm");
  });
});

describe("sending", () => {
  it("sends the one on screen from the connected Gmail and moves the company to Pipeline", async () => {
    db.tables.sales_companies = [row(1, "prospect"), row(2, "prospect")];
    await connect();
    expect(await (await actions()).sendEmailAction(email(1, { subject: "Calls after 5 at José’s" }), true)).toEqual({ ok: true, sentToday: 1 });
    expect(mails()).toHaveLength(1);
    const [head, text] = mails()[0].split("\r\n\r\n");
    expect(head).toContain("From: sam@gmail.com\r\nTo: a1@air1.test\r\n");
    expect(head).not.toMatch(/bcc|cc:/i);
    expect(head).toMatch(/Subject: =\?UTF-8\?B\?/);
    expect(Buffer.from(text.replace(/\r\n/g, ""), "base64").toString("utf8").replace(/\r\n/g, "\n")).toBe(BODY);
    expect(company(1)).toMatchObject({ stage: "emailed", owner_name: "Dan" });
    expect(company(1).next_date).toMatch(/^\d{4}-/);
    expect(company(2).stage).toBe("prospect");
    expect(db.rows("sales_activities").map((a) => a.type)).toEqual(["email", "stage"]);
  });
  it("sends once when pressed twice, in one tab or two", async () => {
    db.tables.sales_companies = [row(1, "prospect")];
    await connect();
    const { sendEmailAction } = await actions();
    const r = await Promise.all([sendEmailAction(email(1), true), sendEmailAction(email(1), true)]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(r.find((x) => !x.ok)).toMatchObject({ then: "drop" });
    expect(mails()).toHaveLength(1);
  });
  it("takes one email, never a list", async () => {
    db.tables.sales_companies = [row(1, "prospect"), row(2, "prospect")];
    await connect();
    const { sendEmailAction } = await actions();
    expect((await sendEmailAction([email(1), email(2)] as never, true)).ok).toBe(false);
    expect((await sendEmailAction(email(1, { to: "a1@air1.test, a2@air2.test" }), true)).ok).toBe(false);
    expect(mails()).toHaveLength(0);
  });
  it("stops at the day's number", async () => {
    db.tables.sales_companies = [row(1, "prospect")];
    db.tables.sales_activities = Array.from({ length: 20 }, (_, i) => ({ id: `a${i}`, company_id: uuid(50 + i), type: i % 2 ? "email" : "followup", at: new Date().toISOString() }));
    await connect();
    expect(await (await actions()).sendEmailAction(email(1), true)).toMatchObject({ ok: false, then: "stop" });
    expect(mails()).toHaveLength(0);
    expect(company(1).stage).toBe("prospect");
  });
  it("puts the company back when Gmail says no, and stops when sending is paused", async () => {
    db.tables.sales_companies = [row(1, "prospect")];
    await connect();
    const { sendEmailAction } = await actions();
    answer = () => Response.json({ error: { message: "User-rate limit exceeded" } }, { status: 429 });
    expect(await sendEmailAction(email(1), true)).toMatchObject({ ok: false, then: "stop" });
    answer = () => new Response("", { status: 401 });
    expect(await sendEmailAction(email(1), true)).toMatchObject({ ok: false, then: "stop", reconnect: true });
    expect(company(1)).toMatchObject({ stage: "prospect", next_date: null, owner_name: null });
    expect(db.rows("sales_activities")).toHaveLength(0);
  });
  it("says so when it can't tell, and warns the next time that company comes up", async () => {
    db.tables.sales_companies = [row(1, "prospect")];
    await connect();
    answer = () => { throw new Error("timeout"); };
    expect(await (await actions()).sendEmailAction(email(1), true)).toMatchObject({ ok: false, then: "stop", text: expect.stringContaining("Sent folder") });
    const { prepareExisting } = await import("@/lib/sales/outreach");
    expect((await prepareExisting(uuid(1)))?.notes[0]).toContain("may have gone already");
  });
  it("needs the operator, their own connection and a complete email", async () => {
    db.tables.sales_companies = [row(1, "prospect")];
    const { sendEmailAction } = await actions();
    expect(await sendEmailAction(email(1), true)).toMatchObject({ ok: false, reconnect: true });
    await connect("someone@else.test");
    expect(await sendEmailAction(email(1), true)).toMatchObject({ ok: false, reconnect: true });
    await connect();
    expect((await sendEmailAction(email(1, { body: "Buy now please, this is a great offer for you." }), true)).ok).toBe(false);
    h.operator = false;
    await expect(sendEmailAction(email(1), true)).rejects.toThrow("404");
    expect(mails()).toHaveLength(0);
  });
  it("only records one that was sent in Gmail by hand", async () => {
    db.tables.sales_companies = [row(1, "prospect")];
    const { openedInGmailAction, sendEmailAction } = await actions();
    await openedInGmailAction(email(1));
    expect(company(1).stage).toBe("prospect");
    expect((await sendEmailAction(email(1), false)).ok).toBe(true);
    expect(company(1).stage).toBe("emailed");
    expect(google).toHaveLength(0);
  });
  it("sends one follow-up, and none to someone who answered", async () => {
    db.tables.sales_companies = [row(1, "emailed", { next_date: "2026-12-28" }), row(2, "replied")];
    await connect();
    const { sendEmailAction } = await actions();
    expect((await sendEmailAction(email(1, { kind: "followup" }), true)).ok).toBe(true);
    expect(company(1).stage).toBe("followed_up");
    expect((await sendEmailAction(email(1, { kind: "followup" }), true)).ok).toBe(false);
    expect((await sendEmailAction(email(2, { kind: "followup" }), true)).ok).toBe(false);
    expect(mails()).toHaveLength(1);
  });
});

describe("a no is final", () => {
  const optedOut = async () => {
    db.tables.sales_companies = [row(1, "emailed", { phone: "(918) 555-0101", place_id: "ov:1" }), row(2, "prospect", { email: "a1@air1.test" })];
    await (await actions()).answeredAction(uuid(1), "no");
    expect(company(1)).toMatchObject({ stage: "lost", lost_reason: OPTED_OUT, next_date: null });
  };
  it("can't be emailed again, by its own page or as another company with the same address", async () => {
    await optedOut();
    await connect();
    const { sendEmailAction } = await actions();
    expect((await sendEmailAction(email(1), true)).ok).toBe(false);
    expect((await sendEmailAction(email(1, { kind: "followup" }), true)).ok).toBe(false);
    expect(await sendEmailAction(email(2, { to: "a1@air1.test" }), true)).toMatchObject({ ok: false, then: "drop" });
    expect(mails()).toHaveLength(0);
    const data = await import("@/lib/sales/data");
    await data.quickLog(uuid(1), "followup", "op");
    await data.changeStage(uuid(1), "prospect", "op");
    expect(company(1).stage).toBe("lost");
  });
  it("can't be deleted, edited or added again", async () => {
    await optedOut();
    const { deleteCompanyAction, createCompanyAction, updateCompanyAction } = await import("@/app/(crm)/crm/actions");
    const fd = (v: Record<string, string>) => { const f = new FormData(); for (const [k, x] of Object.entries(v)) f.set(k, x); return f; };
    await deleteCompanyAction(fd({ id: uuid(1) }));
    expect(company(1)).toBeTruthy();
    expect((await updateCompanyAction({}, fd({ id: uuid(1), name: "New", email: "new@x.test" }))).ok).toBe(false);
    expect((await createCompanyAction({}, fd({ name: "Other name", phone: "918-555-0101", confirm_dupe: "1" }))).text).toContain("no more emails");
    const data = await import("@/lib/sales/data");
    expect(await data.importCompanies([{ name: "Again", place_id: "ov:1" }, { name: "Again 2", email: "A1@air1.test" }], "op")).toEqual({ added: 0, skipped: 2 });
  });
  it("sticks to a company already lost for another reason; a bounce doesn't replace it", async () => {
    db.tables.sales_companies = [row(1, "lost", { lost_reason: "No reply" }), row(2, "emailed")];
    const { answeredAction, findContactedAction } = await actions();
    expect((await findContactedAction("air")).map((c) => c.name).sort()).toEqual(["Air 1", "Air 2"]);
    await answeredAction(uuid(1), "no");
    await answeredAction(uuid(1), "bounced");
    await answeredAction(uuid(2), "bounced");
    expect([company(1).lost_reason, company(2).lost_reason]).toEqual([OPTED_OUT, BOUNCED]);
    expect((await findContactedAction("air")).map((c) => c.name)).toEqual(["Air 2"]);
  });
});

describe("picking from the company list", () => {
  const SITE: Record<string, string> = {};
  const listed = (id: string, name: string, site: string, mail = "") => [id, name, "Tulsa", "74101", 36, -95, "", `https://${site}`, mail, "", ""];
  beforeEach(async () => {
    vi.resetModules();
    const { memo } = await import("@/lib/sales/directory");
    const { mapListed } = await import("@/lib/sales/places");
    const rows = [
      listed("1", "Known Air", "known.test"), listed("2", "Down Air", "down.test", "x@down.test"), listed("3", "Busy Air", "busy.test"), listed("4", "Silent Air", "silent.test"),
      listed("5", "Hale Air", "hale.test", "old@hale.test"), listed("6", "Nomail Air", "nomail.test"), listed("7", "Late Air", "late.test"),
    ];
    memo("", "good-places", () => rows.map((r) => mapListed({ row: r as never, state: "OK", miles: null })));
    Object.assign(SITE, {
      "hale.test": `<p>Mon - Fri 8:00 am - 4:00 pm</p><a href="mailto:office@hale.test">Email</a>`,
      "busy.test": `<p>Our live operators answer the phone 24 hours a day, 7 days a week</p><a href="mailto:a@busy.test">Email</a>`,
      "silent.test": "<p>Heating</p>", "nomail.test": `<a href="mailto:a@gone.test">x</a><a href="mailto:a@nomail.test">x</a>`, "late.test": `<a href="mailto:a@late.test">x</a>`,
    });
    vi.stubGlobal("fetch", vi.fn(async (u: URL) => {
      const url = new URL(u.toString());
      if (url.pathname === "/robots.txt") return new Response("", { status: 404 });
      const html = url.pathname === "/" ? SITE[url.hostname.replace(/^www\./, "")] : undefined;
      return html ? new Response(html, { headers: { "content-type": "text/html" } }) : new Response("", { status: 404 });
    }));
    h.mx.mockImplementation(async (d: string) => { if (d === "nomail.test") throw Object.assign(new Error(), { code: "ENOTFOUND" }); return [{ exchange: "mx", priority: 1 }]; });
    db.tables.sales_companies = [row(1, "lost", { name: "Known Air", lost_reason: OPTED_OUT })];
  });
  it("passes over ones it knows, can't read or can't reach, and uses the address on their own site", async () => {
    const { prepareFromList } = await import("@/lib/sales/outreach");
    const r = await prepareFromList(0);
    const names = r.ready.map((p: Prepared) => p.name);
    expect(names).toContain("Hale Air");
    for (const n of ["Known Air", "Down Air", "Busy Air", "Silent Air", "Nomail Air"]) expect(names).not.toContain(n);
    const hale = r.ready.find((p: Prepared) => p.name === "Hale Air")!;
    expect(hale).toMatchObject({ to: "office@hale.test", at: 4, kind: "email" });
    expect(emailProblem(hale, me)).toBeNull();
    const inCrm = db.rows("sales_companies").find((c) => c.id === hale.id)!;
    expect(inCrm).toMatchObject({ name: "Hale Air", email: "office@hale.test", stage: "prospect", place_id: "ov:5" });
    expect(db.rows("sales_activities").filter((a) => a.company_id === hale.id).every((a) => a.created_by === "ENQOR")).toBe(true);
  });
  it("adds no more than the day needs, goes on where it stopped, and never twice", async () => {
    const { prepareFromList } = await import("@/lib/sales/outreach");
    const one = await prepareFromList(0, 1);
    expect(one.ready.map((p: Prepared) => p.name)).toEqual(["Hale Air"]);
    expect(db.rows("sales_companies")).toHaveLength(2);
    const two = await prepareFromList(one.next!, 1);
    expect(two.ready.map((p: Prepared) => p.name)).toEqual(["Late Air"]);
    expect((await prepareFromList(0, 6)).ready).toEqual([]);
    expect(db.rows("sales_companies").map((c) => c.name)).toEqual(["Known Air", "Hale Air", "Late Air"]);
  });
  it("fills in only what's empty, and says where it's from", async () => {
    SITE["dan.test"] = `<p>Started in 2002 by Dan Hale</p><p>Mon - Fri 8:00 am - 4:00 pm</p><a href="mailto:office@dan.test">Email</a>`;
    db.tables.sales_companies.push(row(2, "prospect", { name: "Dan Air", email: null, website: "https://dan.test" }), row(3, "prospect", { name: "Mine Air", website: "https://dan.test", owner_name: "Sue Pike", notes: "Call after 3", email: "sue@mine.test" }));
    const { prepareExisting } = await import("@/lib/sales/outreach");
    expect((await prepareExisting(uuid(3)))?.body).toContain("Hi Sue,");
    expect(company(3)).toMatchObject({ owner_name: "Sue Pike", email: "sue@mine.test", notes: "Call after 3" });
    const p = await prepareExisting(uuid(2));
    expect(p).toMatchObject({ to: "office@dan.test" });
    expect(company(2)).toMatchObject({ owner_name: "Dan Hale", email: "office@dan.test" });
    expect(company(2).notes).toContain("8:00 am");
    const said = db.rows("sales_activities").find((a) => a.company_id === uuid(2) && a.type === "note")!;
    expect(said).toMatchObject({ created_by: "ENQOR", body: expect.stringMatching(/^Filled in from their website: owner Dan Hale \(“.*Dan Hale.*”, home page\); email office@dan\.test/) });
    expect((await prepareExisting(uuid(2)))?.notes).toContain("The name Dan Hale is from their website.");
  });
  it("looks for a missing email once", async () => {
    db.tables.sales_companies.push(row(2, "prospect", { name: "Silent Air", email: null, website: "https://silent.test" }));
    const { prepareExisting } = await import("@/lib/sales/outreach");
    expect(await prepareExisting(uuid(2))).toBeNull();
    expect(await prepareExisting(uuid(2))).toBeNull();
    expect(db.rows("sales_activities").filter((a) => a.body.startsWith("No email on their website"))).toHaveLength(1);
  });
  it("can send, open or skip one that is only on the list", async () => {
    const { sendEmailAction, skipEmailAction } = await actions();
    const from = (place_id: string, to: string) => ({ id: null, place_id, kind: "email" as const, to, subject: "Calls after 5 at Air", body: BODY });
    expect((await sendEmailAction(from("ov:5", "office@hale.test"), false)).ok).toBe(true);
    await skipEmailAction(from("ov:7", "a@late.test"));
    expect(await sendEmailAction(from("ov:7", "a@late.test"), false)).toMatchObject({ ok: false, then: "drop" });
    expect(db.rows("sales_companies").map((c) => [c.name, c.stage, c.lost_reason ?? null])).toEqual([["Known Air", "lost", OPTED_OUT], ["Hale Air", "emailed", null], ["Late Air", "lost", "Not a fit"]]);
    expect((await sendEmailAction(from("ov:1", "a@known.test"), false)).ok).toBe(false);
  });
});

describe("connecting Gmail", () => {
  const done = async (q: string) => { const { GET } = await import("@/app/(crm)/crm/gmail/done/route"); return GET(new Request(`https://enqor.test/crm/gmail/done?${q}`)); };
  const token = (over = {}, address = "sam@gmail.com") => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ refresh_token: "r", scope: "openid email https://www.googleapis.com/auth/gmail.send", id_token: `x.${Buffer.from(JSON.stringify({ email: address })).toString("base64url")}.y`, ...over })));
  it("asks Google for sending and reading, never for changing or deleting", async () => {
    const { GET } = await import("@/app/(crm)/crm/gmail/connect/route");
    const to = await GET().catch((e: Error) => decodeURIComponent(e.message).replace(/\+/g, " "));
    expect(to).toContain("https://accounts.google.com/o/oauth2/v2/auth");
    expect(to).toContain("scope=openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly&");
    expect(to).toContain("redirect_uri=https://enqor.test/crm/gmail/done");
    expect(to).not.toMatch(/gmail\.(modify|compose|insert|settings)|mail\.google\.com/);
  });
  it("keeps the permission sealed in the browser, and only after the same browser asked", async () => {
    const { GMAIL_COOKIE, STATE_COOKIE, unseal } = await import("@/lib/sales/gmail");
    token();
    await expect(done("code=c&state=s")).rejects.toThrow("gmail=refused");
    h.jar.set(STATE_COOKIE, "s");
    await expect(done("code=c&state=s")).rejects.toThrow(/redirect \/crm\/today\/emails$/);
    const kept = h.jar.get(GMAIL_COOKIE)!;
    expect(kept).not.toContain("sam@gmail.com");
    expect(unseal(kept, "op@enqor.test")).toEqual({ email: "sam@gmail.com", refresh: "r", reads: false });
    expect(unseal(kept, "other@enqor.test")).toBeNull();
    expect(JSON.stringify(db.tables)).not.toContain(kept);
  });
  it("turns away a work account and an unticked box", async () => {
    const { GMAIL_COOKIE, STATE_COOKIE } = await import("@/lib/sales/gmail");
    for (const [over, address, why] of [[{}, "me@work.test", "personal"], [{ scope: "openid email" }, "sam@gmail.com", "scope"]] as const) {
      h.jar.set(STATE_COOKIE, "s"); token(over, address);
      await expect(done("code=c&state=s")).rejects.toThrow(`gmail=${why}`);
      expect(h.jar.has(GMAIL_COOKIE)).toBe(false);
    }
  });
});

describe("a company's history", () => {
  it("tells each step once, in plain words", () => {
    const line = (type: string, body: string | null, by = "ENQOR") => historyLine({ type, body, created_by: by } as never);
    expect([
      line("stage", "Added · To contact"), line("stage", "Added · To contact", "op"), line("note", "Filled in from their website: email x."), line("email", "Subject: x"), line("stage", "To contact → Emailed"),
      line("followup", null), line("reply", null), line("stage", "Emailed → Lost (Asked for no more emails)"), line("stage", "Replied → Call booked"), line("note", "mine", "op"),
    ]).toEqual(["Picked from the company list", "Added", "Details filled in from their website", "First email sent", null, "Follow-up sent", "They answered", "Lost: asked for no more emails", "Moved to Call booked", null]);
  });
});

describe("a long CRM", () => {
  it("reads past the first thousand companies", async () => {
    db.tables.sales_companies = Array.from({ length: 2300 }, (_, i) => row(i + 1, "emailed"));
    const { listCompanies, importCompanies } = await import("@/lib/sales/data");
    expect(await listCompanies()).toHaveLength(2300);
    expect(await importCompanies([{ name: "x", email: "a2250@air2250.test" }], "op")).toEqual({ added: 0, skipped: 1 });
  });
});
