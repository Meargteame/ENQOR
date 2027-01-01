/**
 * What companies wrote back, pure logic: whose answer it is, whether it's a clear no, and a ready answer
 * in the settled terms. A no can't be undone, so only plain ones count; the rest is asked on screen.
 */
import { PLAN_PRICES } from "@/lib/offer";
import { OPT_OUT } from "./email-writer";
import { loggedSubject } from "./daily";
import { greetingName } from "./owner-name";
import { firstName, type Activity, type Company, type SalesSettings } from "./model";
import type { Incoming } from "./gmail";

const FREEMAIL = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|aol|icloud|me|mac|comcast|att|sbcglobal|bellsouth|verizon|cox|charter|earthlink|protonmail|proton)\.(com|net|me)$/i;
const domainOf = (email: string) => email.split("@")[1]?.toLowerCase() ?? "";
/** Anyone at the company can answer, unless its address is a gmail or the like. */
const sender = (email: string) => (FREEMAIL.test(domainOf(email)) ? email.toLowerCase() : domainOf(email));

/** The searches that find answers and bounces, and nothing else in the mailbox. */
export function searchesFor(emails: string[]): string[] {
  const who = [...new Set(emails.map(sender))].filter((s) => /^[a-z0-9.@_+-]+$/.test(s));
  const out: string[] = [];
  for (let i = 0; i < who.length; i += 15) out.push(`in:anywhere newer_than:30d -from:me {${who.slice(i, i + 15).map((s) => `from:${s}`).join(" ")}}`);
  // Someone may answer from another address: the subject is ours, with their name in it.
  return who.length ? [...out, "in:anywhere newer_than:30d -from:me subject:calls", "in:anywhere newer_than:30d from:mailer-daemon"] : [];
}

const bareSubject = (s: string) => s.toLowerCase().replace(/^((re|fwd?|aw|antw)\s*:\s*|following up\s*:\s*)+/i, "").replace(/\s+/g, " ").trim();
export type Emailed = Pick<Company, "id" | "email"> & { subjects: string[] };
/** The one company this message is from. Null when it could be two, or none. */
export function whose(m: Pick<Incoming, "from" | "subject">, all: Emailed[]): string | null {
  const only = (list: Emailed[]) => (list.length === 1 ? list[0].id : null);
  const exact = all.filter((c) => c.email?.toLowerCase() === m.from);
  if (exact.length) return only(exact);
  const domain = domainOf(m.from);
  const same = domain && !FREEMAIL.test(domain) ? all.filter((c) => c.email && domainOf(c.email) === domain) : [];
  if (same.length) return only(same);
  const subject = bareSubject(m.subject);
  return subject.length > 8 ? only(all.filter((c) => c.subjects.some((s) => bareSubject(s) === subject))) : null;
}

/** The address a bounce is about, when it's for good. A delay or a spam block isn't. */
export function bouncedAddress(m: Pick<Incoming, "text">, emails: string[]): string | null {
  if (!/address not found|couldn'?t be found|could not be found|does(n'?t| not) exist|no such user|user unknown|unknown user|mailbox (unavailable|not found)|unable to receive mail|\b5\.1\.[0-3]\b/i.test(m.text)) return null;
  const text = m.text.toLowerCase();
  return emails.find((e) => new RegExp(`(^|[^a-z0-9._%+-])${e.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9-]|$)`).test(text)) ?? null;
}

/** What they wrote themselves, without our email quoted under it. */
export function ownWords(text: string): string {
  let t = text.replace(/\r\n?/g, "\n").replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  for (const cut of [/^[ >]*On [^\n]{6,120}(\n[^\n]{0,120})?wrote:\s*$/m, /^[ >]*-{2,} ?(Original Message|Forwarded message) ?-{2,}/im, /^[ >]*From: .+\n[ >]*(Sent|Date|To): /m, /^_{5,}\s*$/m, /^-- ?$/m]) {
    const i = t.search(cut);
    if (i >= 0) t = t.slice(0, i);
  }
  return t.split("\n").filter((l) => !/^\s*>/.test(l) && !/^\s*(sent|get outlook) (from|for) /i.test(l)).join("\n").replaceAll(OPT_OUT, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 3000);
}

const STOP = /\b(unsubscribe|(remove|take) (me|us|my|our)\b[^.\n]{0,40}\b(off|from|list)|remove (me|us)( please)?[.!]*$|stop (emailing|e-mailing|contacting|messaging)|stop sending (me |us )?(these |this |any )?(e-?mails?|messages?|spam)|(don'?t|do not|never) (e-?mail|contact|message|write( to)?) (me|us|again|this)|no more e-?mails?)\b/im;
const PLAIN_NO = /^((hi|hello|hey)\b[^\n]{0,30}\n+)?(no(pe)?[.!]*(\n|$)|no,? thank(s| you)|not interested|(we|i)('re| are|'m| am) (not interested|all set)|(we|i)('ll| will) pass)/i;
const HEDGE = /\?|\b(but|maybe|later|right now|at (this|the) (time|moment)|yet|however|unless|until|next (week|month|year)|call me)\b/i;
export type Reading = "no" | "maybe" | "answer";
/** `no` only when it can't be read another way. `maybe` is put to the operator. */
export function readAnswer(words: string, subject = ""): Reading {
  const t = words.trim();
  if (/^no thanks$/i.test(subject.trim()) && t.length < 40) return "no";
  if (STOP.test(t) && !/\?/.test(t)) return "no";
  const no = PLAIN_NO.test(t);
  if (no && t.length <= 160 && !HEDGE.test(t)) return "no";
  return no || STOP.test(t) || /\b(not interested|no,? thank|all set|already (have|use)|don'?t need|too (expensive|busy)|not (now|right now|at this time))\b/i.test(t) ? "maybe" : "answer";
}

// ---------------------------------------------------------------------------
// How an answer is kept on the timeline: their words, then one line for ENQOR to answer in the right place
// ---------------------------------------------------------------------------
export type ReplyMeta = Pick<Incoming, "id" | "thread" | "from" | "fromName" | "subject" | "ref">;
const MARK = "\n\nGmail: ";
export const replyBody = (words: string, m: ReplyMeta) => `${words || "(No words, perhaps only a picture.)"}${MARK}${JSON.stringify({ id: m.id, thread: m.thread, from: m.from, fromName: m.fromName.slice(0, 80), subject: m.subject.slice(0, 200), ref: m.ref })}`;
export function parseReply(body: string | null): { words: string; meta: ReplyMeta | null } {
  const i = body?.lastIndexOf(MARK) ?? -1;
  if (!body || i < 0) return { words: body ?? "", meta: null };
  try { return { words: body.slice(0, i), meta: JSON.parse(body.slice(i + MARK.length)) as ReplyMeta }; } catch { return { words: body, meta: null }; }
}
/** Every Gmail message already on a timeline, so it's read once. */
export const messageIds = (acts: Pick<Activity, "body">[]) => new Set(acts.flatMap((a) => { const id = a.body?.match(/"id":"([\w-]+)","thread"/)?.[1] ?? a.body?.match(/\(message ([\w-]+)\)$/)?.[1]; return id ? [id] : []; }));

export const ANSWERED_NOTE = "You answered: ";
export const NOTHING_NEEDED = "No answer needed";
/** Their newest answer, when nothing has been written back since. */
export function waitingAnswer(acts: Activity[]): Activity | null {
  const newest = (f: (a: Activity) => boolean) => acts.filter(f).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
  const theirs = newest((a) => a.type === "reply");
  const mine = newest((a) => a.type === "note" && (!!a.body?.startsWith(ANSWERED_NOTE) || !!a.body?.startsWith(NOTHING_NEEDED)));
  return theirs && (!mine || mine.at < theirs.at) ? theirs : null;
}
export const subjectsOf = (acts: Activity[]) => acts.flatMap((a) => (a.type === "email" || a.type === "followup" ? [loggedSubject(a)] : [])).filter((s): s is string => !!s);

// ---------------------------------------------------------------------------
// The ready answer
// ---------------------------------------------------------------------------
/** The terms on /pricing and /refunds. Change them here when they change there. */
const TOPICS: Array<[RegExp, string]> = [
  [/\b(how (does|do|would) (it|this|that)|what (is|does) (it|this|enqor)|more (info|information|details)|tell me more|explain)\b/i, "When you miss a call from a mobile, ENQOR texts the caller within seconds in your company's name. Your team sees who called and is reminded until someone calls back. You can follow one call from start to finish here: https://www.enqor.site/#how"],
  [/\b(price|pricing|costs?|how much|charges?|fees?|rates?|expensive)\b/i, `There are three plans, by how many calls you miss: ${PLAN_PRICES} a month, with calls and texts included and no setup fee. They're side by side here: https://www.enqor.site/pricing. If at least 10 calls from mobiles are missed in your first 30 days of texting and none of those callers replies, I refund your first month.`],
  [/\b((my|our|same|keep|new|change|port)\b[^.?\n]{0,25}\bnumber|forward)\b/i, "You keep the number you have. The calls you miss are forwarded to ENQOR."],
  [/\b(contract|commit(ment)?|cancel|long[- ]term|month to month)\b/i, "It's month to month. If you cancel, you keep it until the end of the month you've paid for."],
];
export function readyAnswer(c: Pick<Company, "owner_name">, words: string, subject: string, s: Pick<SalesSettings, "your_name" | "address">): { subject: string; body: string } {
  const asked = TOPICS.filter(([re]) => re.test(words)).map(([, say]) => say);
  return {
    subject: /^re:/i.test(subject) ? subject : `Re: ${subject || "ENQOR"}`,
    body: [
      `Hi ${c.owner_name ? greetingName(c.owner_name) : firstName(null)},`,
      "Thanks for writing back.",
      ...asked,
      `Would a 15-minute video call work${asked.length ? "" : ", so I can show you how it works"}? Send me a day and time that suit you, with your time zone.`,
      [s.your_name || "{Your name}", "ENQOR", s.address || "{Your mailing address}"].join("\n"),
    ].join("\n\n"),
  };
}
export function answerProblem(e: { to: string; subject: string; body: string }): string | null {
  if (!/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(e.to)) return "That email address doesn't look right.";
  if (!e.subject.trim() || /[\r\n]/.test(e.subject) || e.subject.length > 250) return "The subject is empty or too long.";
  if (e.body.trim().length < 10 || e.body.length > 10_000) return "The answer is empty or too long.";
  return /\{Your (name|mailing address)\}/.test(e.body) ? "A blank in curly brackets still has to be filled in." : null;
}
