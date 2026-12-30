/**
 * Sales CRM (/crm), pure logic: stages, what a quick log does to a company, template filling,
 * CSV and HTML-backup import mapping, the morning digest text. No database access here.
 */

import { OFFER_TEXT, OPT_OUT } from "./first-email";
import { CLIENT_HOLDS_PHONE_ACCOUNT, FIRST_PAYMENT_LINE, GUARANTEE_LINE, OFFER, usd } from "@/lib/offer";

export const STAGES = ["prospect", "emailed", "followed_up", "replied", "call_booked", "pilot", "paying", "lost"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  prospect: "To contact",
  emailed: "Emailed",
  followed_up: "Followed up",
  replied: "Replied",
  call_booked: "Call booked",
  pilot: "First month",
  paying: "Paying",
  lost: "Lost",
};
export const isStage = (s: unknown): s is Stage => typeof s === "string" && (STAGES as readonly string[]).includes(s);
/** Companies (/crm/companies) lists only who is still to contact. Every later stage, Lost included, is on Pipeline. */
export const PIPELINE_STAGES: readonly Stage[] = STAGES.filter((s) => s !== "prospect");
export const isToContact = (c: { stage: Stage }) => c.stage === "prospect";
/** The CRM's one search: name, owner, email, city, state, phone and tags. An empty search matches everything. */
export function matchesSearch(c: Pick<Company, "name" | "owner_name" | "email" | "city" | "state" | "phone" | "tags">, q: string): boolean {
  const needle = q.trim().toLowerCase();
  return !needle || [c.name, c.owner_name, c.email, c.city, c.state, c.phone, c.tags].join(" ").toLowerCase().includes(needle);
}
const ORDER = Object.fromEntries(STAGES.map((s, i) => [s, i])) as Record<Stage, number>;

export const ACTIVITY_TYPES = ["email", "followup", "reply", "call", "meeting", "note", "stage", "setup", "result"] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
export const ACTIVITY_LABEL: Record<ActivityType, string> = {
  email: "Sent first email",
  followup: "Sent follow-up",
  reply: "They replied",
  call: "Called",
  meeting: "Video call",
  note: "Note",
  stage: "Stage changed",
  setup: "Setup step done",
  result: "Result",
};
/** Who a step is by when ENQOR took it itself. Everything else is the operator's own. */
export const ASSISTANT = "ENQOR";
export const FILLED_IN = "Filled in from their website: ";
/**
 * One line of a company's history, in plain words. Null for steps another line already tells, like the
 * stage change that comes with an email.
 */
export function historyLine(a: Pick<Activity, "type" | "body" | "created_by">): string | null {
  const body = a.body ?? "";
  switch (a.type) {
    case "email": return "First email sent";
    case "followup": return "Follow-up sent";
    case "reply": return "They answered";
    case "stage": {
      if (/^(Added|Imported)/.test(body)) return a.created_by === ASSISTANT ? "Picked from the company list" : "Added";
      const lost = body.match(/Lost \((.+)\)$/)?.[1];
      if (lost) return `Lost: ${lost.charAt(0).toLowerCase()}${lost.slice(1)}`;
      const to = body.match(/→ (.+)$/)?.[1];
      return to && !["Emailed", "Followed up", "Replied"].includes(to) ? `Moved to ${to}` : null;
    }
    case "note": return body.startsWith(FILLED_IN) ? "Details filled in from their website" : body.startsWith(LOOKED) ? "Website read, no email found" : body.startsWith("You answered: ") ? "You answered" : null;
    default: return ACTIVITY_LABEL[a.type];
  }
}
export const LOOKED = "No email on their website";
/** The one-click logs on a company page. */
export const QUICK_LOGS = ["email", "followup", "reply", "call", "meeting"] as const;
export type QuickLog = (typeof QUICK_LOGS)[number];

export const SOURCES = ["Find companies", "Google Maps", "Facebook group", "LinkedIn", "TikTok", "Referral", "Website", "Other"];
export const CRMS = ["Housecall Pro", "Jobber", "ServiceTitan", "None / paper", "Other"];
/** They asked not to be emailed again. Final: such a company keeps its place in the CRM so it can never be found, added or emailed again. */
export const OPTED_OUT = "Asked for no more emails";
/** Their mailbox turned the email away. */
export const BOUNCED = "Email bounced";
/** The most emails a day from one Gmail account. Google allows more, but mail nobody asked for gets an account blocked long before. */
export const MAX_GOAL = 50;
export const LOST_REASONS = ["No reply", OPTED_OUT, BOUNCED, "Not interested", "Price", "Already has a tool", "Bad timing", "Not a fit", "Other"];
export const isOptedOut = (c: { stage: Stage; lost_reason: string | null }) => c.stage === "lost" && c.lost_reason === OPTED_OUT;

/** For a client whose phone account you set up with them. With managed accounts most of it ticks itself. */
export const SETUP_STEPS: Array<[string, string]> = [
  ["form", "Their setup form is in"],
  ["twilio", "Phone account opened with them, in their name"],
  ["connect", "Phone account connected in ENQOR"],
  ["safety", "Texts limited to the US, text fraud protection on"],
  ["a2p", "Texting registration sent to carriers"],
  ["calls", "Forwarding is on"],
  ["test2", "Test missed call arrived"],
  ["team", "Their team and on-call person added"],
  ["crm", "Housecall Pro or Jobber connected, if they use one"],
  ["a2pok", "Carriers approved texting"],
  ["texton", "Texting is on and tested. The first month starts"],
];

export type Company = {
  id: string;
  name: string;
  owner_name: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  city: string | null;
  state: string | null;
  reviews: number | null;
  crm: string | null;
  source: string | null;
  stage: Stage;
  next_date: string | null;
  price: number | null;
  tags: string | null;
  notes: string | null;
  lost_reason: string | null;
  paid_since: string | null;
  pilot_start: string | null;
  pilot_end: string | null;
  baseline_missed: number | null;
  job_value: number | null;
  result: string | null;
  setup: Record<string, boolean>;
  org_id: string | null;
  place_id: string | null;
  created_at: string;
  updated_at: string;
};
export type Activity = { id: string; company_id: string; type: ActivityType; body: string | null; at: string; created_by: string | null };
export type Template = { id: string; name: string; subject: string; body: string; position: number };
export type SalesSettings = {
  your_name: string | null;
  address: string | null;
  youtube: string | null;
  daily_goal: number;
  followup_days: number;
  timezone: string;
  morning_email: boolean;
  digest_hour: number;
  last_digest_on: string | null;
};

/** Fields a company can be created or edited with (everything else is managed by the app). */
export const EDITABLE = ["name", "owner_name", "email", "phone", "website", "city", "state", "reviews", "crm", "source", "next_date", "price", "tags", "notes"] as const;
export type CompanyInput = Partial<Pick<Company, (typeof EDITABLE)[number]>> & { name: string; stage?: Stage; place_id?: string | null };

// ---------------------------------------------------------------------------
// Dates (always in the operator's timezone)
// ---------------------------------------------------------------------------
export function localDate(now: Date, tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}
export function localHour(now: Date, tz: string): number {
  try {
    return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(now)) % 24;
  } catch {
    return now.getUTCHours();
  }
}
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
}

export const isOpen = (c: Pick<Company, "stage">) => c.stage !== "paying" && c.stage !== "lost";
export type Due = "late" | "today" | "later" | null;
export function dueState(c: Pick<Company, "stage" | "next_date">, today: string): Due {
  if (!c.next_date || !isOpen(c)) return null;
  return c.next_date < today ? "late" : c.next_date === today ? "today" : "later";
}

// ---------------------------------------------------------------------------
// What changes when the stage changes or a quick log is made
// ---------------------------------------------------------------------------
/**
 * Extra fields to write when a company moves to `to`. The first month's dates aren't set here: they
 * count from the day texting goes live, not from the day the client joins.
 */
export function stagePatch(c: Pick<Company, "stage" | "pilot_start" | "paid_since">, to: Stage, today: string): Partial<Company> {
  const patch: Partial<Company> = { stage: to };
  if (to === "paying" && !c.paid_since) patch.paid_since = today;
  if (to === "paying" || to === "lost") patch.next_date = null;
  return patch;
}

/**
 * A quick log keeps the pipeline honest without extra clicks: sending the first email moves a
 * company to Emailed and sets the follow-up date; a reply makes it due today; and so on. Stages
 * only move forward this way (logging a call never drags a paying customer back).
 */
export function quickLogPatch(c: Pick<Company, "stage" | "pilot_start" | "paid_since">, type: QuickLog, today: string, followupDays: number): Partial<Company> {
  const forward = (to: Stage) => (ORDER[c.stage] < ORDER[to] && c.stage !== "lost" ? stagePatch(c, to, today) : {});
  switch (type) {
    case "email":
      return { ...forward("emailed"), next_date: addDays(today, followupDays) };
    case "followup":
      return { ...forward("followed_up"), next_date: addDays(today, 7) };
    case "reply":
      return { ...forward("replied"), next_date: today };
    case "meeting":
      return forward("call_booked");
    case "call":
      return {};
  }
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------
export const TEMPLATE_VARS = ["{Company}", "{First name}", "{City}", "{YouTube link}", "{Your name}", "{Your mailing address}"];
export function firstName(owner: string | null | undefined): string {
  return (owner ?? "").trim().split(/\s+/)[0] || "there";
}
export function fillTemplate(text: string, c: Pick<Company, "name" | "owner_name" | "city"> | null, s: Pick<SalesSettings, "your_name" | "address" | "youtube">): string {
  const v: Record<string, string> = {
    "{Company}": c?.name ?? "{Company}",
    "{First name}": c ? firstName(c.owner_name) : "{First name}",
    "{City}": c?.city ?? "",
    "{YouTube link}": s.youtube || "{YouTube link}",
    "{Your name}": s.your_name || "{Your name}",
    "{Your mailing address}": s.address || "{Your mailing address}",
  };
  return text.replace(/\{(Company|First name|City|YouTube link|Your name|Your mailing address)\}/g, (m) => v[m] ?? m);
}
/** WhatsApp chat link for a phone number; US numbers without a country code get +1. */
export function whatsappUrl(phone: string | null | undefined): string | null {
  let d = (phone ?? "").replace(/\D/g, "");
  if (d.length === 10) d = `1${d}`;
  return d.length >= 11 && d.length <= 15 ? `https://wa.me/${d}` : null;
}
/** `from` picks which of the Google accounts signed in to this browser opens it. */
export function gmailUrl(to: string, subject: string, body: string, from?: string | null): string {
  return `https://mail.google.com/mail/?${from ? `authuser=${encodeURIComponent(from)}&` : ""}view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * What these say about the offer comes from src/lib/offer.ts. A CRM that already has templates keeps its
 * own copies, so "Use the current offer" on the Templates page is how the operator takes a change.
 */
/** Standard emails from earlier offers. "Use the current offer" removes them. */
export const RETIRED_TEMPLATES = ["Call booked: what to have ready", "Texting approved: pilot starts", "Pilot check-in (week 2)", "Pilot results (day 30)"];

export const DEFAULT_TEMPLATES: Array<Omit<Template, "id">> = [
  {
    name: "Problem interview (no pitch)",
    subject: "quick question about missed calls at {Company}",
    position: -1,
    body: `Hi {First name},

I'm researching how small HVAC companies handle calls they can't pick up, and I'd value 2 minutes of your view. I'm not selling anything in this email.

1. Roughly how many calls do you miss in a busy week, and what usually happens to those callers?
2. What do you use today when you can't pick up (voicemail, an answering service, a family member, an AI)?
3. If every missed caller got a text from you within seconds, what would that be worth to you a month?

Even a one-line answer helps a lot. Thank you!

{Your name}
{Your mailing address}
Not interested? Just reply "no" and I won't email again.`,
  },
  {
    name: "First email",
    subject: "Daytime calls at {Company}",
    position: 0,
    body: `Hi {First name},

When your team is out on jobs during the day, who answers the phone at {Company}? If nobody can, the caller may try the next company.

${OFFER_TEXT.join("\n\n")}

{Your name}
ENQOR
{Your mailing address}
${OPT_OUT}`,
  },
  {
    // The same words as the daily follow-up (daily.ts), which also fills in the date.
    name: "Follow-up",
    subject: "Following up on missed calls at {Company}",
    position: 1,
    body: `Hi {First name},

I wrote to you recently about calls that {Company} can't pick up. ENQOR texts those callers back within seconds, in your company's name.

When a call rings out, who checks that it got a callback? If at least ${OFFER.guaranteeMinCalls} calls from mobiles are missed in your first ${OFFER.guaranteeDays} days of texting and none of those callers replies, I refund your first month.

Can I show you on a 15-minute video call this week? You can also see how it works here: https://www.enqor.site/#how

{Your name}
ENQOR
{Your mailing address}
${OPT_OUT}`,
  },
  {
    name: "After the call: how to start",
    subject: "Starting ENQOR at {Company}",
    position: 2,
    body: `Hi {First name},

Thanks for your time today. Here's how to start:

1. Pay for the first month, ${usd(OFFER.monthly)}. The invoice is attached, or I'll send it today.
2. Fill in one form, about 5 minutes. I'll email it as soon as the payment arrives. Have your IRS letter with your EIN next to you.
${CLIENT_HOLDS_PHONE_ACCOUNT ? `3. We open your phone account together on a video call, about 20 minutes. It's in your company's name. The phone company bills you, and I take that amount off your next invoice.
4.` : "3."} Turn on forwarding on your business phone, about 1 minute. You'll get the exact steps for your phone company.

Missed calls and voicemails are caught from the day forwarding is on. Texting starts once US phone carriers approve your business, usually one to three weeks later.

${FIRST_PAYMENT_LINE}

There's no setup fee and no contract. ${GUARANTEE_LINE}

{Your name}`,
  },
  {
    name: "Welcome: form received",
    subject: "We have what we need, {First name}",
    position: 3,
    body: `Hi {First name},

Thank you, your form is in. Here's what happens now:

${CLIENT_HOLDS_PHONE_ACCOUNT ? "- We open your phone account together on one video call, about 20 minutes. What time suits you?\n- Then we" : "- We"} get your number ready and send your registration to the carriers.
- You get an email when it's time to turn on forwarding. It takes about a minute.
- Carriers usually take one to three weeks to approve texting. Until then we catch your missed calls and voicemails, and email your team.

Need anything? Reply to this email at any hour. A person answers within one hour.

{Your name}`,
  },
  {
    name: "Texting is live",
    subject: "Your missed callers now get a text",
    position: 4,
    body: `Hi {First name},

US phone carriers approved {Company}. From now on, when a call from a mobile is missed, the caller gets a text from your business within seconds. Your first month of texting starts today.

To see it work, call your business number from another mobile and let it ring.

Anything that looks off, just reply. A person answers within one hour, day or night.

{Your name}`,
  },
  {
    name: "Week 1 check-in",
    subject: "How is it going at {Company}?",
    position: 5,
    body: `Hi {First name},

You've had a week of missed-call texts. Is anything confusing, or worded differently from how you'd say it? Tell me and we'll change it today.

{Your name}`,
  },
  {
    name: "First month results",
    subject: "Your first month with ENQOR",
    position: 6,
    body: `Hi {First name},

Your first month of texting is done. ENQOR caught [Y] missed calls, [R] callers texted back, and [Z] became booked jobs (about $[amount]).

Your next month is due on [date]. The invoice is attached.

If something should work better for you, tell me and we'll sort it out.

{Your name}`,
  },
  {
    name: "Refund: nobody replied",
    subject: "Your refund for {Company}",
    position: 7,
    body: `Hi {First name},

In your first month of texting, [Y] calls from mobiles were missed and none of the callers replied. We promised to refund your first month if that happened, so your ${usd(OFFER.monthly)} is on its way back.

You can stop here, or we can look at the wording and your hours together and keep going. It's up to you.

{Your name}`,
  },
];

// ---------------------------------------------------------------------------
// Import: CSV (Google Sheets / Excel) and the old ENQOR-CRM.html backup
// ---------------------------------------------------------------------------
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === "\t") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const COLUMNS: Record<string, string[]> = {
  name: ["company", "company name", "name", "business", "business name"],
  owner_name: ["owner", "owner name", "contact", "contact name", "first name"],
  email: ["email", "e-mail", "email address"],
  phone: ["phone", "phone number", "telephone"],
  website: ["website", "site", "url", "web"],
  city: ["city", "town"],
  state: ["state", "st"],
  reviews: ["reviews", "google reviews", "review count"],
  crm: ["crm"],
  source: ["source"],
  notes: ["notes", "note"],
};
/** Header row → company inputs. Unknown columns are ignored; rows without a company name are dropped. */
export function csvToCompanies(text: string): { rows: CompanyInput[]; error?: string } {
  const rows = parseCsv(text);
  if (rows.length < 2) return { rows: [], error: "Paste a header row and at least one company." };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const idx = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
  if (idx.name < 0) return { rows: [], error: 'No "Company" column found in the header row.' };
  const out: CompanyInput[] = [];
  for (const r of rows.slice(1)) {
    const v: Record<string, string> = {};
    for (const [k, i] of Object.entries(idx)) if (i >= 0) v[k] = (r[i] ?? "").trim();
    if (!v.name) continue;
    out.push(cleanInput({ ...v, name: v.name, source: v.source || "Google Maps" }));
  }
  return { rows: out };
}

/** Trims text, empties to null, numbers to numbers; never trusts a stage it doesn't know. */
export function cleanInput(v: Record<string, unknown>): CompanyInput {
  const text = (x: unknown, max = 500) => {
    const s = typeof x === "string" ? x.trim().slice(0, max) : x == null ? "" : String(x).trim().slice(0, max);
    return s || null;
  };
  const num = (x: unknown) => {
    const n = typeof x === "number" ? x : Number(String(x ?? "").replace(/[$,\s]/g, ""));
    return String(x ?? "").trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
  };
  const date = (x: unknown) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
  return {
    name: text(v.name, 200) ?? "",
    owner_name: text(v.owner_name, 120),
    email: text(v.email, 200)?.toLowerCase() ?? null,
    phone: text(v.phone, 40),
    website: text(v.website, 300),
    city: text(v.city, 100),
    state: text(v.state, 60),
    reviews: num(v.reviews) === null ? null : Math.round(num(v.reviews)!),
    crm: text(v.crm, 60),
    source: text(v.source, 60),
    next_date: date(v.next_date),
    price: num(v.price),
    tags: text(v.tags, 200),
    notes: text(v.notes, 5000),
    ...(isStage(v.stage) ? { stage: v.stage } : {}),
    ...(typeof v.place_id === "string" && v.place_id ? { place_id: v.place_id } : {}),
  };
}

export const sameCompany = (a: Pick<Company, "name" | "email">, b: Pick<CompanyInput, "name" | "email">) =>
  (!!a.email && !!b.email && a.email.toLowerCase() === b.email.toLowerCase()) || a.name.trim().toLowerCase() === b.name.trim().toLowerCase();

type HtmlCompany = Record<string, unknown> & { id?: string; name?: string; owner?: string; nextDate?: string; stage?: string; pilot?: Record<string, unknown>; setup?: Record<string, boolean>; paidSince?: string; lostReason?: string };
type HtmlActivity = { companyId?: string; type?: string; text?: string; at?: string };
/** Maps a backup downloaded from ENQOR-CRM.html (localStorage format) to rows for these tables. */
export function fromHtmlBackup(json: unknown): {
  companies: Array<{ oldId: string; input: CompanyInput; extra: Partial<Company> }>;
  activities: Array<{ oldCompanyId: string; type: ActivityType; body: string | null; at: string }>;
  templates: Array<Omit<Template, "id">>;
  settings: Partial<SalesSettings>;
  error?: string;
} {
  const d = json as { companies?: HtmlCompany[]; activities?: HtmlActivity[]; templates?: Array<Record<string, string>>; settings?: Record<string, unknown> };
  if (!d || !Array.isArray(d.companies)) return { companies: [], activities: [], templates: [], settings: {}, error: "That file isn't an ENQOR-CRM.html backup." };
  const companies = d.companies
    .filter((c) => typeof c.name === "string" && c.name.trim())
    .map((c) => {
      const p = (c.pilot ?? {}) as Record<string, unknown>;
      const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
      const dt = (x: unknown) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
      return {
        oldId: String(c.id ?? ""),
        input: cleanInput({ ...c, owner_name: c.owner, next_date: c.nextDate }),
        extra: {
          stage: isStage(c.stage) ? c.stage : "prospect",
          lost_reason: typeof c.lostReason === "string" ? c.lostReason || null : null,
          paid_since: dt(c.paidSince),
          pilot_start: dt(p.start),
          pilot_end: dt(p.end),
          baseline_missed: n(p.baselineMissed),
          job_value: n(p.jobValue),
          result: typeof p.result === "string" ? p.result || null : null,
          setup: c.setup && typeof c.setup === "object" ? Object.fromEntries(Object.entries(c.setup).filter(([, v]) => v === true)) : {},
        } as Partial<Company>,
      };
    });
  const activities = (d.activities ?? [])
    .filter((a) => a.companyId && typeof a.at === "string" && (ACTIVITY_TYPES as readonly string[]).includes(String(a.type)))
    .map((a) => ({ oldCompanyId: String(a.companyId), type: a.type as ActivityType, body: a.text ? String(a.text).slice(0, 5000) : null, at: a.at! }));
  const templates = (d.templates ?? [])
    .filter((t) => t && typeof t.name === "string")
    .map((t, i) => ({ name: String(t.name).slice(0, 120), subject: String(t.subject ?? "").slice(0, 300), body: String(t.body ?? "").slice(0, 20000), position: i }));
  const s = d.settings ?? {};
  const settings: Partial<SalesSettings> = {};
  if (typeof s.yourName === "string" && s.yourName) settings.your_name = s.yourName;
  if (typeof s.address === "string" && s.address) settings.address = s.address;
  if (typeof s.youtube === "string" && s.youtube) settings.youtube = s.youtube;
  if (typeof s.dailyGoal === "number" && s.dailyGoal >= 1) settings.daily_goal = Math.min(MAX_GOAL, Math.round(s.dailyGoal));
  if (typeof s.followupDays === "number" && s.followupDays >= 1 && s.followupDays <= 60) settings.followup_days = Math.round(s.followupDays);
  return { companies, activities, templates, settings };
}

// ---------------------------------------------------------------------------
// Morning digest
// ---------------------------------------------------------------------------
export function digestText(input: {
  today: string;
  late: Array<Pick<Company, "name" | "next_date" | "stage">>;
  dueToday: Array<Pick<Company, "name" | "stage">>;
  pilotsEnding: Array<Pick<Company, "name" | "pilot_end">>;
  toContact: number;
  dailyGoal: number;
  sentYesterday: number;
  link: string;
}): { subject: string; text: string } | null {
  const { late, dueToday, pilotsEnding } = input;
  const lines: string[] = [];
  const list = (title: string, rows: string[]) => { if (rows.length) lines.push(title, ...rows.slice(0, 10).map((r) => `  - ${r}`), ...(rows.length > 10 ? [`  and ${rows.length - 10} more`] : []), ""); };
  list(`Overdue (${late.length})`, late.map((c) => `${c.name} · ${STAGE_LABEL[c.stage]} · was due ${c.next_date}`));
  list(`Due today (${dueToday.length})`, dueToday.map((c) => `${c.name} · ${STAGE_LABEL[c.stage]}`));
  list(`First months ending soon (${pilotsEnding.length})`, pilotsEnding.map((c) => `${c.name} · ends ${c.pilot_end}. Send their results, and check the refund promise on their page.`));
  lines.push(`Outreach: ${input.sentYesterday} email${input.sentYesterday === 1 ? "" : "s"} sent yesterday. Today's goal: ${input.dailyGoal}. ${input.toContact} compan${input.toContact === 1 ? "y" : "ies"} waiting in To contact.`, "", `Open your CRM: ${input.link}`);
  const n = late.length + dueToday.length;
  const subject = n
    ? `ENQOR CRM: ${n} follow-up${n === 1 ? "" : "s"} today${late.length ? ` (${late.length} overdue)` : ""}`
    : pilotsEnding.length
      ? `ENQOR CRM: ${pilotsEnding.length} first month${pilotsEnding.length === 1 ? "" : "s"} ending soon`
      : `ENQOR CRM: nothing due today. Time to email ${input.dailyGoal} new companies`;
  return { subject, text: lines.join("\n") };
}
