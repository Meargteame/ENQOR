/**
 * Sales CRM (/crm), pure logic: stages, what a quick log does to a company, template filling,
 * CSV and HTML-backup import mapping, the morning digest text. No database access here.
 */

export const STAGES = ["prospect", "emailed", "followed_up", "replied", "call_booked", "pilot", "paying", "lost"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  prospect: "To contact",
  emailed: "Emailed",
  followed_up: "Followed up",
  replied: "Replied",
  call_booked: "Call booked",
  pilot: "Free pilot",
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

export const SETUP_STEPS: Array<[string, string]> = [
  ["signup", "Signed up at enqor.site"],
  ["twilio", "Twilio account and billing"],
  ["connect", "Twilio connected in ENQOR"],
  ["a2p", "Texting registration (A2P) started"],
  ["a2pok", "A2P approved"],
  ["safety", "Geo permissions + SMS pumping protection"],
  ["calls", "Call forwarding / call mode set"],
  ["team", "Team and on-call added"],
  ["crm", "CRM connected (if they use one)"],
  ["test1", "Test enquiry worked"],
  ["test2", "Test missed call worked"],
  ["texton", "A2P approved → texting switched on, pilot started"],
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
/** Extra fields to write when a company moves to `to`. */
export function stagePatch(c: Pick<Company, "stage" | "pilot_start" | "paid_since">, to: Stage, today: string): Partial<Company> {
  const patch: Partial<Company> = { stage: to };
  if (to === "pilot" && !c.pilot_start) Object.assign(patch, { pilot_start: today, pilot_end: addDays(today, 30) });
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

export const DEFAULT_TEMPLATES: Array<Omit<Template, "id">> = [
  {
    name: "Problem interview (no pitch)",
    subject: "quick question about missed calls at {Company}",
    position: -1,
    body: `Hi {First name},

I'm researching how small HVAC companies handle calls they can't pick up, and I'd really value 2 minutes of your view. I'm not selling anything in this email.

1. Roughly how many calls do you miss in a busy week, and what usually happens to those callers?
2. What do you use today when you can't pick up (voicemail, an answering service, a family member, an AI)?
3. If missed callers got answered and booked automatically, would that be worth $99 a month to you? Why or why not?

Even a one-line answer helps a lot. Thank you!

{Your name}
{Your mailing address}
Not interested? Just reply "no" and I won't email again.`,
  },
  {
    name: "First email",
    subject: "missed calls at {Company}",
    position: 0,
    body: `Hi {First name},

When you're on a job and miss a call, most callers don't leave a message. They call the next company.

ENQOR catches those calls. Every missed call becomes a lead with the caller's number and their voicemail written out, and your team gets an alert right away. Once your number is approved for texting, each missed caller also gets a text from your business within seconds, so they wait for you instead of calling someone else.

It works with the number you already have, and leads can go straight into Housecall Pro or Jobber.

50-second tour: {YouTube link}

I set it all up for you on one 30-minute call, and it's free for 30 days, counted from the day texting goes live. Would you be open to a quick call this week?

{Your name}
ENQOR · enqor.site
{Your mailing address}
Not interested? Just reply "no" and I won't email again.`,
  },
  {
    name: "Follow-up",
    subject: "Re: missed calls at {Company}",
    position: 1,
    body: `Hi {First name}, quick follow-up. Roughly how many calls do you miss in a busy week?

If it's more than a couple, a free 30 days of ENQOR will show you exactly how many, and win some of them back. I do the setup.
If now's not a good time, no problem at all.

{Your name}`,
  },
  {
    name: "Call booked: what to have ready",
    subject: "ENQOR setup call: what to have ready",
    position: 2,
    body: `Hi {First name},

Thanks, looking forward to it. I'll do the setup while we talk; it takes about 30 minutes. Please have:
- A card for Twilio, the phone company that carries the calls and texts. You pay them directly: a few dollars a month plus small one-time registration fees.
- Your business's legal name, EIN, address and website (US carriers need these to approve your texting).
- Your phone, so we can set up forwarding of missed calls from your current number.
- Your Housecall Pro or Jobber login, if you use one.

Missed calls and voicemails are caught from day one. Texting starts when carriers approve it, usually in 1–3 weeks, and your free 30 days start then.

{Your name}`,
  },
  {
    name: "Texting approved: pilot starts",
    subject: "Your texting is live: free 30 days start today",
    position: 3,
    body: `Hi {First name},

Good news: carriers approved your number, so from now on every missed caller gets a text from your business within seconds. Your free 30 days start today.

Anything that looks off, just reply here and I'll fix it.

{Your name}`,
  },
  {
    name: "Pilot check-in (week 2)",
    subject: "How's ENQOR going?",
    position: 4,
    body: `Hi {First name},

Quick check-in on your free month. Has anything been confusing or annoying? And have any of the missed callers turned into jobs?

Honest feedback helps a lot.

{Your name}`,
  },
  {
    name: "Pilot results (day 30)",
    subject: "Your 30 days with ENQOR",
    position: 5,
    body: `Hi {First name},

Your free 30 days are up. Before we started you said you miss about [X] calls a week. In these 30 days ENQOR caught [Y] missed calls and [Z] turned into booked jobs (about $[amount]).

To keep it running it's $[price]/month, and you can cancel anytime. Want me to keep it on?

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
  list(`Pilots ending soon (${pilotsEnding.length})`, pilotsEnding.map((c) => `${c.name} · ends ${c.pilot_end}. Ask for a testimonial and offer the paid plan.`));
  lines.push(`Outreach: ${input.sentYesterday} email${input.sentYesterday === 1 ? "" : "s"} sent yesterday. Today's goal: ${input.dailyGoal}. ${input.toContact} compan${input.toContact === 1 ? "y" : "ies"} waiting in To contact.`, "", `Open your CRM: ${input.link}`);
  const n = late.length + dueToday.length;
  const subject = n
    ? `ENQOR CRM: ${n} follow-up${n === 1 ? "" : "s"} today${late.length ? ` (${late.length} overdue)` : ""}`
    : pilotsEnding.length
      ? `ENQOR CRM: ${pilotsEnding.length} pilot${pilotsEnding.length === 1 ? "" : "s"} ending soon`
      : `ENQOR CRM: nothing due today. Time to email ${input.dailyGoal} new companies`;
  return { subject, text: lines.join("\n") };
}
