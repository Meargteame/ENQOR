/**
 * The day's sales emails, pure logic: who is next, what the follow-up says, and what an email must
 * hold before it may go out. Nothing here sends: every email leaves on one press by the operator.
 */
import { shortName, OPT_OUT, type WrittenEmail } from "./email-writer";
import { greetingName } from "./owner-name";
import { MAX_GOAL, dueState, firstName, isOptedOut, type Activity, type Company, type SalesSettings } from "./model";

/** 20 a day to begin with. 10 is what the database began with, before anyone chose. */
export const FIRST_GOAL = 20;
export const startingGoal = (saved: number) => (saved === 10 ? FIRST_GOAL : Math.min(saved, MAX_GOAL));
/** 30 in the second week, then up to 50 if it goes well. Only ever suggested: the operator sets the number. */
export function nextGoal(goal: number, daysSending: number): number | null {
  return daysSending >= 14 && goal >= 30 && goal < MAX_GOAL ? MAX_GOAL : daysSending >= 7 && goal < 30 ? 30 : null;
}

/** Emailed and silent so far: the daily emails look after these, so Today doesn't list them one by one. */
export const inEmailFlow = (c: Pick<Company, "stage" | "email">) => !!c.email && (c.stage === "emailed" || c.stage === "followed_up");

export type DayPlan = {
  /** One follow-up each, for whoever didn't answer the first email. */
  followUps: Company[];
  /** Added by hand or from Find companies, and not emailed yet. */
  waiting: Company[];
  /** Still to contact with no email yet, but a website ENQOR can look on. */
  noEmail: Company[];
  /** Got both emails, and still silent. */
  quiet: Company[];
};
export function planDay(companies: Company[], today: string): DayPlan {
  const never = new Set(companies.filter(isOptedOut).flatMap((c) => (c.email ? [c.email.toLowerCase()] : [])));
  const open = companies.filter((c) => c.email && !never.has(c.email.toLowerCase()));
  const due = (c: Company) => ["late", "today"].includes(dueState(c, today) ?? "");
  return {
    followUps: open.filter((c) => c.stage === "emailed" && due(c)).sort((a, b) => a.next_date!.localeCompare(b.next_date!)),
    waiting: open.filter((c) => c.stage === "prospect").sort((a, b) => a.created_at.localeCompare(b.created_at)),
    noEmail: companies.filter((c) => c.stage === "prospect" && !c.email && c.website).sort((a, b) => a.created_at.localeCompare(b.created_at)),
    quiet: open.filter((c) => c.stage === "followed_up" && due(c)),
  };
}

/** An email logged on the timeline starts with its subject, so a follow-up can name it. */
export const logBody = (subject: string, body: string) => `Subject: ${subject}\n\n${body}`;
export const loggedSubject = (a: Pick<Activity, "body"> | undefined) => a?.body?.match(/^Subject: (.+)$/m)?.[1].trim() ?? null;

const longDay = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: tz }).format(new Date(iso));
/** The one follow-up, in the words approved on 2026-12-30. It says it's a second email instead of posing as a reply. */
export function followUpEmail(c: Pick<Company, "name" | "owner_name" | "city">, first: { at: string; subject: string | null } | null, s: Pick<SalesSettings, "your_name" | "address" | "timezone">): Pick<WrittenEmail, "subject" | "body"> {
  const co = shortName(c.name, c.city);
  return {
    subject: first?.subject ? `Following up: ${first.subject}` : `Following up on missed calls at ${co}`,
    body: [
      `Hi ${c.owner_name ? greetingName(c.owner_name) : firstName(null)},`,
      `I wrote to you${first ? ` on ${longDay(first.at, s.timezone)}` : " recently"} about calls that ${co} can't pick up. ENQOR texts those callers back within seconds, in your company's name.`,
      "When a call rings out, who checks that it got a callback? If at least 10 calls from mobiles are missed in your first 30 days of texting and none of those callers replies, I refund your first month.",
      "Can I show you on a 15-minute video call this week? You can also see how it works here: https://www.enqor.site/#how",
      [s.your_name || "{Your name}", "ENQOR", s.address || "{Your mailing address}", OPT_OUT].join("\n"),
    ].join("\n\n"),
  };
}

const flat = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** Why this email may not go out yet, in words for the screen. US law (CAN-SPAM) needs the address and a way to say no. */
export function emailProblem(e: { to: string; subject: string; body: string }, s: Pick<SalesSettings, "your_name" | "address">): string | null {
  if (!s.your_name || !s.address) return "Add your name and mailing address in Settings first.";
  if (!/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(e.to) || e.to.length > 200) return "That email address doesn't look right.";
  if (!e.subject.trim() || /[\r\n]/.test(e.subject) || e.subject.length > 200) return "The subject is empty or too long.";
  if (e.body.trim().length < 40 || e.body.length > 10_000) return "The email is empty or too long.";
  if (/\{(Company|First name|City|YouTube link|Your name|Your mailing address)\}/.test(`${e.subject} ${e.body}`)) return "A blank in curly brackets still has to be filled in.";
  if (!flat(e.body).includes(flat(s.address))) return "Your mailing address is missing. US law needs it in every sales email.";
  if (!/no thanks|won't email|won’t email|unsubscribe|opt out/i.test(e.body)) return "The line that lets them say no is missing. US law needs it in every sales email.";
  return null;
}

/** "Hi Dan," tells the CRM the owner's name, so the follow-up greets them the same way. */
export function greetedName(body: string): string | null {
  const name = body.match(/^\s*Hi ([^,\n]{2,60}),/)?.[1].trim();
  return name && !/^there$/i.test(name) ? name : null;
}

/** Finds an answer from this company in Gmail, from their address or to this subject. */
export function repliesUrl(email: string, subject: string | null, from?: string | null): string {
  const q = `in:anywhere -from:me {from:${email}${subject ? ` subject:"${subject.replace(/"/g, "")}"` : ""}}`;
  return `https://mail.google.com/mail/?${from ? `authuser=${encodeURIComponent(from)}` : ""}#search/${encodeURIComponent(q)}`;
}
