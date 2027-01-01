import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerProblem, bouncedAddress, messageIds, ownWords, parseReply, readAnswer, readyAnswer, replyBody, searchesFor, waitingAnswer, whose } from "@/lib/sales/answers";
import { OPT_OUT } from "@/lib/sales/email-writer";
import { BOUNCED, OPTED_OUT, historyLine } from "@/lib/sales/model";
import { FakeDb } from "./fake-db";

const h = vi.hoisted(() => ({ db: null as unknown, jar: new Map<string, string>() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (h.jar.has(k) ? { value: h.jar.get(k) } : undefined), set: () => {} }) }));
vi.mock("@/lib/ops", () => ({ requireOperator: async () => ({ id: "1", email: "op@enqor.test" }) }));
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => h.db }));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const me = { your_name: "Sam Sender", address: "1 Main St, Austin, TX 78701" };
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
type Mail = { id: string; from: string; subject: string; text: string; headers?: Record<string, string>; at?: number; html?: boolean };
const asGmail = (m: Mail) => ({ id: m.id, threadId: `t-${m.id}`, internalDate: String(m.at ?? Date.now()), payload: { mimeType: "multipart/alternative", headers: Object.entries({ From: m.from, Subject: m.subject, "Message-ID": `<${m.id}@mail.test>`, ...m.headers }).map(([name, value]) => ({ name, value })), parts: [{ mimeType: m.html ? "text/html" : "text/plain", body: { data: b64(m.text) } }] } });

describe("reading what they wrote", () => {
  it("keeps their words and drops ours", () => {
    expect(ownWords(`Sounds good, call me.\r\n\r\nOn Mon, Jan 4, 2027 at 9:00 AM Sam Sender <sam@gmail.com> wrote:\r\n> Hi Dan,\r\n> ${OPT_OUT}`)).toBe("Sounds good, call me.");
    expect(ownWords(`How much?\nSent from my iPhone\n\nOn Mon, Jan 4, 2027 at 9:00 AM Sam Sender\n<sam@gmail.com> wrote:\nHi Dan`)).toBe("How much?");
    expect(ownWords(`Yes please\n\n-----Original Message-----\nFrom: Sam`)).toBe("Yes please");
    expect(ownWords(`Tell me more\n\nFrom: Sam Sender\nSent: Monday\nTo: Dan\nHi`)).toBe("Tell me more");
    expect(readAnswer(ownWords(`Yes, interested.\n${OPT_OUT}`))).toBe("answer");
  });
  it("takes only a plain no as a no", () => {
    for (const t of ["No thanks", "no thank you.", "No, thanks!\nDan", "Hi Sam,\n\nNot interested.\n\nDan Hale", "NO", "Nope.", "We're all set", "Please remove me from your list", "Unsubscribe", "Stop emailing me", "Please don't contact us again.", "Take us off your mailing list please"]) expect(readAnswer(t), t).toBe("no");
    expect(readAnswer("", "no thanks")).toBe("no");
  });
  it("leaves the rest to the operator", () => {
    for (const t of ["Not interested right now, but try me in March", "No thanks, unless it's cheaper?", "We already have an answering service", "Too expensive for us", "No thanks, we use a service at the moment"]) expect(readAnswer(t), t).toBe("maybe");
    for (const t of ["No problem, call me tomorrow", "How much is it?", "Yes", "Can you unsubscribe callers who text back STOP?", "Nobody picks up after 5, tell me more", "We miss about 10 a week", "I know, it's bad. Call me"]) expect(readAnswer(t), t).not.toBe("no");
  });
  it("knows whose it is, or says it doesn't", () => {
    const all = [{ id: "a", email: "office@hale.test", subjects: ["Calls after 5 at Hale"] }, { id: "b", email: "pike.air@gmail.com", subjects: ["Daytime calls at Pike"] }, { id: "c", email: "x@twin.test", subjects: [] }, { id: "d", email: "y@twin.test", subjects: [] }];
    expect(whose({ from: "office@hale.test", subject: "x" }, all)).toBe("a");
    expect(whose({ from: "dan@hale.test", subject: "x" }, all)).toBe("a");
    expect(whose({ from: "someone@gmail.com", subject: "hello" }, all)).toBeNull();
    expect(whose({ from: "joe@yahoo.com", subject: "RE: Fwd: Daytime calls at Pike" }, all)).toBe("b");
    expect(whose({ from: "joe@yahoo.com", subject: "Re: Following up: Calls after 5 at Hale" }, all)).toBe("a");
    expect(whose({ from: "z@twin.test", subject: "x" }, all)).toBeNull();
  });
  it("searches for them and nothing else", () => {
    const q = searchesFor(["office@hale.test", "dan@hale.test", "pike.air@gmail.com", "odd}addr@x.test"]);
    expect(q[0]).toBe("in:anywhere newer_than:30d -from:me {from:hale.test from:pike.air@gmail.com from:x.test}");
    expect(q).toHaveLength(3);
    expect(searchesFor([])).toEqual([]);
    expect(searchesFor(Array.from({ length: 31 }, (_, i) => `a@b${i}.test`))).toHaveLength(5);
  });
  it("tells a dead address from a delay or a spam block", () => {
    const all = ["info@hale.test", "me.info@hale.test"];
    expect(bouncedAddress({ text: "Address not found\nYour message wasn't delivered to me.info@hale.test because" }, all)).toBe("me.info@hale.test");
    expect(bouncedAddress({ text: "Delivery incomplete. There was a temporary problem delivering to info@hale.test. Gmail will retry" }, all)).toBeNull();
    expect(bouncedAddress({ text: "Message blocked. Your message to info@hale.test has been blocked" }, all)).toBeNull();
  });
});

describe("the ready answer", () => {
  it("answers what they asked in the settled terms and asks for a time", () => {
    const a = readyAnswer({ owner_name: "Dan Hale" }, "How much does it cost, and do we keep our number?", "Re: Calls after 5 at Hale", me);
    expect(a.subject).toBe("Re: Calls after 5 at Hale");
    expect(a.body).toMatch(/^Hi Dan,\n\nThanks for writing back\.\n\nThere are three plans, by how many calls you miss: Starter is \$199, Growth is \$299 and Pro is \$499 a month/);
    expect(a.body).toContain("You keep the number you have.");
    expect(a.body).not.toContain("month to month");
    expect(a.body).toContain("15-minute video call");
    expect(answerProblem({ to: "dan@hale.test", ...a })).toBeNull();
    expect(readyAnswer({ owner_name: null }, "Yes", "", me)).toMatchObject({ subject: "Re: ENQOR", body: expect.stringContaining("Hi there,") });
    expect(answerProblem({ to: "dan@hale.test", ...readyAnswer({ owner_name: null }, "Yes", "", { your_name: null, address: null }) })).toContain("curly");
  });
  it("keeps their words apart from what ENQOR needs to answer", () => {
    const meta = { id: "m1", thread: "t1", from: "dan@hale.test", fromName: "Dan", subject: "Re: x", ref: "<a@b>" };
    const body = replyBody("How much?\n\nGmail: is what I use", meta);
    expect(parseReply(body)).toEqual({ words: "How much?\n\nGmail: is what I use", meta });
    expect(parseReply("typed by hand")).toEqual({ words: "typed by hand", meta: null });
    expect([...messageIds([{ body }, { body: "The email to x came back: the address doesn't work. (message m2)" }, { body: null }])]).toEqual(["m1", "m2"]);
  });
  it("waits until it's answered", () => {
    const act = (type: string, at: string, body = "x") => ({ id: at, company_id: "a", type, body, at, created_by: null }) as never;
    expect(waitingAnswer([act("reply", "2027-01-05")])).toBeTruthy();
    expect(waitingAnswer([act("reply", "2027-01-05"), act("note", "2027-01-06", "You answered: Re: x")])).toBeNull();
    expect(waitingAnswer([act("reply", "2027-01-05"), act("note", "2027-01-06", "You answered: Re: x"), act("reply", "2027-01-07")])).toBeTruthy();
    expect(waitingAnswer([act("reply", "2027-01-05"), act("note", "2027-01-06", "my own note")])).toBeTruthy();
    expect(historyLine({ type: "note", body: "You answered: Re: x\n\nHi", created_by: "op" })).toBe("You answered");
  });
});

describe("looking in Gmail", () => {
  let db: FakeDb, box: Mail[], bounces: string[], calls: Array<{ url: string; init: RequestInit }>;
  const co = (n: number) => db.rows("sales_companies").find((c) => c.id === uuid(n))!;
  const acts = (n: number, type?: string) => db.rows("sales_activities").filter((a) => a.company_id === uuid(n) && (!type || a.type === type));
  beforeEach(async () => {
    db = new FakeDb(); h.db = db; h.jar.clear();
    vi.stubEnv("INTEGRATIONS_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64")); vi.stubEnv("GMAIL_CLIENT_ID", "c"); vi.stubEnv("GMAIL_CLIENT_SECRET", "s"); vi.stubEnv("PUBLIC_BASE_URL", "https://enqor.test");
    const names = ["Hale", "Pike", "Gone", "Quiet", "Later"];
    const sent = new Date(Date.now() - 5 * 864e5).toISOString();
    db.tables.sales_settings = [{ id: 1, ...me, timezone: "UTC", daily_goal: 20, followup_days: 4 }];
    db.tables.sales_companies = names.map((n, i) => ({ id: uuid(i + 1), name: `${n} Air`, email: `office@${n.toLowerCase()}.test`, stage: "emailed", lost_reason: null, owner_name: null, next_date: "2027-01-01", updated_at: new Date().toISOString(), setup: {} }));
    db.tables.sales_activities = names.map((n, i) => ({ id: `s${i}`, company_id: uuid(i + 1), type: "email", body: `Subject: Calls after 5 at ${n}\n\nHi`, at: sent, created_by: "op" }));
    box = [
      { id: "m1", from: "Dan Hale <dan@hale.test>", subject: "Re: Calls after 5 at Hale", text: "How much is it?\n\nOn Mon, Jan 4, 2027 at 9:00 AM Sam <sam@gmail.com> wrote:\n> reply \"no thanks\"" },
      { id: "m2", from: "office@pike.test", subject: "Re: Calls after 5 at Pike", text: "<div>No thanks</div><blockquote>Hi</blockquote>", html: true },
      { id: "m3", from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject: "Delivery Status Notification (Failure)", text: "Address not found\noffice@gone.test" },
      { id: "m4", from: "office@quiet.test", subject: "Automatic reply: Calls", text: "I'm away", headers: { "Auto-Submitted": "auto-replied" } },
      { id: "m5", from: "office@later.test", subject: "Re: Calls after 5 at Later", text: "No thanks, maybe next year" },
      { id: "m6", from: "news@shop.test", subject: "Calls for papers", text: "Unsubscribe" },
    ];
    bounces = ["m3"]; calls = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string | URL, init: RequestInit = {}) => {
      const url = u.toString(); calls.push({ url, init });
      if (url.includes("oauth2")) return Response.json({ access_token: "at", expires_in: 3600 });
      if (url.endsWith("/messages/send")) return Response.json({ id: "sent" });
      const one = url.match(/messages\/([\w-]+)\?/)?.[1];
      if (one) return Response.json(asGmail(box.find((m) => m.id === one)!));
      return Response.json({ messages: box.filter((m) => bounces.includes(m.id) === decodeURIComponent(url).includes("mailer-daemon")).map(({ id }) => ({ id })) });
    }));
    const { seal, GMAIL_COOKIE } = await import("@/lib/sales/gmail");
    h.jar.set(GMAIL_COOKIE, seal({ email: "sam@gmail.com", refresh: `r${Math.random()}`, reads: true }, "op@enqor.test"));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const actions = () => import("@/app/(crm)/crm/answer-actions");

  it("moves each company to where its answer puts it, and sends nothing", async () => {
    expect(await (await actions()).checkAnswersAction()).toEqual({ ok: true, answered: 2, no: 1, bounced: 1 });
    expect([1, 2, 3, 4, 5].map((n) => [co(n).stage, co(n).lost_reason])).toEqual([["replied", null], ["lost", OPTED_OUT], ["lost", BOUNCED], ["emailed", null], ["replied", null]]);
    expect(parseReply(acts(1, "reply")[0].body)).toMatchObject({ words: "How much is it?", meta: { from: "dan@hale.test", fromName: "Dan Hale", thread: "t-m1", ref: "<m1@mail.test>" } });
    expect(calls.some((c) => c.url.endsWith("/send"))).toBe(false);
  });
  it("counts each message once", async () => {
    const { checkAnswersAction } = await actions();
    await checkAnswersAction();
    const before = db.rows("sales_activities").length;
    expect(await checkAnswersAction()).toEqual({ ok: true, answered: 0, no: 0, bounced: 0 });
    expect(db.rows("sales_activities")).toHaveLength(before);
  });
  it("hears a no that comes after a yes, or after the company was given up on", async () => {
    db.rows("sales_companies")[0].stage = "replied";
    Object.assign(db.rows("sales_companies")[1], { stage: "lost", lost_reason: "No reply" });
    box = [{ id: "n1", from: "dan@hale.test", subject: "Re: x", text: "Please stop emailing me" }, { id: "n2", from: "office@pike.test", subject: "Re: y", text: "unsubscribe" }];
    await (await actions()).checkAnswersAction();
    expect([co(1).lost_reason, co(2).lost_reason]).toEqual([OPTED_OUT, OPTED_OUT]);
  });
  it("leaves mail from before the first email alone", async () => {
    box = [{ id: "o1", from: "office@hale.test", subject: "Your invoice", text: "Unsubscribe", at: Date.now() - 20 * 864e5 }];
    expect(await (await actions()).checkAnswersAction()).toMatchObject({ answered: 0, no: 0 });
    expect(co(1).stage).toBe("emailed");
  });
  it("sends one answer to whoever wrote, in the same conversation, once", async () => {
    const { checkAnswersAction, sendAnswerAction } = await actions();
    await checkAnswersAction();
    const a = readyAnswer({ owner_name: "Dan" }, "How much is it?", "Re: Calls after 5 at Hale", me);
    expect(await sendAnswerAction(uuid(1), a.subject, a.body)).toEqual({ ok: true });
    const sent = JSON.parse(String(calls.find((c) => c.url.endsWith("/send"))!.init.body));
    const raw = Buffer.from(sent.raw, "base64url").toString("utf8");
    expect(sent.threadId).toBe("t-m1");
    expect(raw).toContain("To: dan@hale.test\r\n");
    expect(raw).toContain("In-Reply-To: <m1@mail.test>\r\nReferences: <m1@mail.test>");
    expect(raw).not.toContain("List-Unsubscribe");
    expect(co(1).stage).toBe("replied");
    expect((await sendAnswerAction(uuid(1), a.subject, a.body)).ok).toBe(false);
    expect((await sendAnswerAction(uuid(2), a.subject, a.body)).ok).toBe(false);
    expect(calls.filter((c) => c.url.endsWith("/send"))).toHaveLength(1);
  });
  it("needs permission to read, and says when it has to be connected again", async () => {
    const { checkAnswersAction } = await actions();
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (u.includes("oauth2") ? Response.json({ access_token: "at", expires_in: 3600 }) : new Response("", { status: 403 }))));
    expect(await checkAnswersAction()).toEqual({ ok: false, reconnect: true });
    const { seal, GMAIL_COOKIE } = await import("@/lib/sales/gmail");
    h.jar.set(GMAIL_COOKIE, seal({ email: "sam@gmail.com", refresh: "r", reads: false }, "op@enqor.test"));
    expect(await checkAnswersAction()).toEqual({ ok: false, reconnect: true });
    expect(db.rows("sales_activities")).toHaveLength(5);
  });
});
