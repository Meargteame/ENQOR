import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/integrations/email";
import { env } from "@/lib/env";
import { resolveSettings } from "@/lib/settings";
import type { Organization, Quote } from "@/lib/types";
import { dateToZonedInput, localParts, quoteLow, quoteNeedsNudge, zonedInputToDate } from "./rules";

const DAY = 86_400_000;

/** What the owner's weekly email reports, for one window. Every figure comes straight from the records. */
export interface WeekStats {
  from: string;
  to: string;
  enquiries: number;
  booked: number;
  bookedValue: number;
  missedCalls: number;
  missedReached: number;
  medianFirstPersonMs: number | null;
  notReached: number;
  openQuotes: number;
  openQuoteValue: number;
  quotesNeedNudge: number;
  quotesWon: number;
  quotesWonValue: number;
  tasksOverdue: number;
  /** Visits customers booked themselves by text, and review requests sent. */
  bookedByText?: number;
  reviewsAsked?: number;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export async function weekStats(org: Organization, from: Date, to: Date, now = new Date()): Promise<WeekStats> {
  const db = adminDb();
  const f = from.toISOString();
  const t = to.toISOString();
  const settings = resolveSettings(org.settings);
  const [{ data: created }, { data: bookedRows }, { data: calls }, { data: open }, { data: won }, { data: overdue }, { data: selfServe }] = await Promise.all([
    db.from("leads").select("created_at, first_human_contact_at, status").eq("org_id", org.id).gte("created_at", f).lt("created_at", t),
    db.from("leads").select("job_value, quote_amount").eq("org_id", org.id).eq("status", "booked").gte("booked_at", f).lt("booked_at", t),
    db.from("calls").select("missed, recovered_at").eq("org_id", org.id).eq("missed", true).gte("created_at", f).lt("created_at", t),
    db.from("quotes").select("*").eq("org_id", org.id).eq("status", "sent"),
    db.from("quotes").select("*").eq("org_id", org.id).eq("status", "accepted").gte("decided_at", f).lt("decided_at", t),
    db.from("tasks").select("id").eq("org_id", org.id).is("done_at", null).lt("due_at", now.toISOString()),
    db.from("lead_events").select("type, actor").eq("org_id", org.id).in("type", ["appointment_booked", "review_requested"]).gte("created_at", f).lt("created_at", t),
  ]);
  const own = (selfServe ?? []) as Array<{ type: string; actor: string }>;
  const leads = (created ?? []) as Array<{ created_at: string; first_human_contact_at: string | null; status: string }>;
  const openQuotes = (open ?? []) as Quote[];
  const wonQuotes = (won ?? []) as Quote[];

  // "Needs a nudge" needs each quote's last call or text from the team.
  const leadIds = [...new Set(openQuotes.map((q) => q.lead_id))];
  const { data: touches } = leadIds.length
    ? await db
        .from("lead_events")
        .select("lead_id, created_at")
        .in("lead_id", leadIds)
        .in("type", ["contact_attempt", "manual_sms"])
        .not("actor_user_id", "is", null)
    : { data: [] };
  const last = new Map<string, string>();
  for (const e of (touches ?? []) as Array<{ lead_id: string; created_at: string }>) {
    if (e.created_at > (last.get(e.lead_id) ?? "")) last.set(e.lead_id, e.created_at);
  }

  return {
    from: f,
    to: t,
    enquiries: leads.length,
    booked: (bookedRows ?? []).length,
    bookedValue: (bookedRows ?? []).reduce((s, l) => s + Number(l.job_value ?? l.quote_amount ?? 0), 0),
    missedCalls: (calls ?? []).length,
    missedReached: (calls ?? []).filter((c) => c.recovered_at).length,
    medianFirstPersonMs: median(
      leads.filter((l) => l.first_human_contact_at).map((l) => Math.max(0, +new Date(l.first_human_contact_at!) - +new Date(l.created_at))),
    ),
    notReached: leads.filter((l) => !l.first_human_contact_at && l.status === "new").length,
    openQuotes: openQuotes.length,
    openQuoteValue: openQuotes.reduce((s, q) => s + (quoteLow(q.options) ?? 0), 0),
    quotesNeedNudge: openQuotes.filter((q) => quoteNeedsNudge(q, last.get(q.lead_id) ?? null, now, settings.quotes.nudgeDays)).length,
    quotesWon: wonQuotes.length,
    quotesWonValue: wonQuotes.reduce((s, q) => s + Number((q.chosen_option != null ? q.options[q.chosen_option]?.amount : quoteLow(q.options)) ?? 0), 0),
    tasksOverdue: (overdue ?? []).length,
    bookedByText: own.filter((e) => e.type === "appointment_booked" && e.actor === "customer").length,
    reviewsAsked: own.filter((e) => e.type === "review_requested").length,
  };
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function dur(ms: number | null) {
  if (ms === null) return "no one reached yet";
  const m = Math.round(ms / 60_000);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}
function span(s: WeekStats, tz: string) {
  const fmt = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(d);
  return `${fmt(new Date(s.from))} – ${fmt(new Date(+new Date(s.to) - 1))}`;
}

/** Plain-text weekly email. Only lines with something to say beyond the core three. */
export function renderWeeklySummary(org: Pick<Organization, "name" | "timezone">, s: WeekStats): { subject: string; text: string } {
  const lines = [
    `Your week at ${org.name} (${span(s, org.timezone)})`,
    "",
    `Enquiries: ${s.enquiries}`,
    `Booked: ${plural(s.booked, "job")}${s.booked ? `, ${usd(s.bookedValue)}` : ""}`,
    `Median time to reach a new enquiry: ${dur(s.medianFirstPersonMs)}`,
  ];
  if (s.notReached) lines.push(`Still waiting for a first call: ${s.notReached}`);
  if (s.missedCalls) lines.push(`Missed calls: ${s.missedCalls}, ${s.missedReached} reached since`);
  if (s.bookedByText) lines.push(`Visits customers booked by text: ${s.bookedByText}`);
  if (s.reviewsAsked) lines.push(`Review requests sent: ${s.reviewsAsked}`);
  if (s.openQuotes || s.quotesWon) {
    lines.push("");
    if (s.openQuotes) lines.push(`Quotes waiting on an answer: ${s.openQuotes}, ${usd(s.openQuoteValue)}`);
    if (s.quotesNeedNudge) lines.push(`  ${plural(s.quotesNeedNudge, "quote")} ${s.quotesNeedNudge === 1 ? "needs" : "need"} a nudge`);
    if (s.quotesWon) lines.push(`Quotes won this week: ${s.quotesWon}, ${usd(s.quotesWonValue)}`);
  }
  if (s.tasksOverdue) lines.push("", `Overdue follow-ups: ${s.tasksOverdue}`);
  lines.push("", `Full report: ${env.baseUrl()}/reports?days=7`, "", "You get this every Monday morning. Turn it off on the Reports page.");
  return {
    subject: `Your week: ${plural(s.enquiries, "enquiry", "enquiries")}, ${s.booked} booked${s.booked ? ` (${usd(s.bookedValue)})` : ""}`,
    text: lines.join("\n"),
  };
}

/** Sends the summary to one address and logs it (staff audience, no lead). */
export async function deliverSummary(org: Organization, to: string, mail: { subject: string; text: string }) {
  const res = await sendEmail({ to, subject: `[ENQOR] ${mail.subject}`, text: mail.text });
  await adminDb().from("messages").insert({
    org_id: org.id,
    lead_id: null,
    direction: "outbound",
    channel: "email",
    audience: "staff",
    to_addr: to,
    subject: mail.subject,
    body: mail.text,
    status: res.status,
    provider_id: res.providerId,
    automated: true,
  });
}

/** The local Monday a summary sent at `now` belongs to, if it's due (Monday from 8 AM, or Tuesday as a catch-up). */
export function summaryWeek(now: Date, tz: string): string | null {
  const { day, minutes } = localParts(now, tz);
  const today = dateToZonedInput(now, tz).slice(0, 10);
  if (day === "mon" && minutes >= 8 * 60) return today;
  if (day === "tue") return new Date(Date.parse(`${today}T00:00:00Z`) - DAY).toISOString().slice(0, 10);
  return null;
}

/** Sends each business's weekly email once per week to owners and admins with email alerts on. */
export async function sendWeeklySummaries(now = new Date()): Promise<number> {
  const { data: orgs } = await adminDb().from("organizations").select("*");
  let sent = 0;
  for (const org of (orgs ?? []) as Organization[]) {
    if (!resolveSettings(org.settings).weeklySummary.enabled) continue;
    const week = summaryWeek(now, org.timezone);
    if (!week) continue;
    // A business that joined after that week ended has nothing in it: no "0 enquiries" as a welcome.
    if (org.created_at && new Date(org.created_at) >= zonedInputToDate(`${week}T00:00`, org.timezone)!) continue;
    // Claim the week first: a duplicate insert means it already went (or is going) out.
    const { data: claim, error } = await adminDb().from("weekly_summaries").insert({ org_id: org.id, week }).select("id").single();
    if (error || !claim) continue;
    try {
      const to = zonedInputToDate(`${week}T00:00`, org.timezone)!;
      const from = new Date(to.getTime() - 7 * DAY);
      const stats = await weekStats(org, from, to, now);
      const { data: members } = await adminDb().from("memberships").select("email, role, notify_email").eq("org_id", org.id);
      const recipients = ((members ?? []) as Array<{ email: string | null; role: string; notify_email: boolean }>).filter(
        (m) => m.email && m.notify_email && (m.role === "owner" || m.role === "admin"),
      );
      const mail = renderWeeklySummary(org, stats);
      for (const m of recipients) await deliverSummary(org, m.email!, mail);
      await adminDb().from("weekly_summaries").update({ recipients: recipients.length, stats }).eq("id", claim.id);
      sent += recipients.length;
    } catch (e) {
      // Release the claim so the next run tries again.
      await adminDb().from("weekly_summaries").delete().eq("id", claim.id);
      console.error("weekly summary failed", org.id, e);
    }
  }
  return sent;
}

let lastCheck = 0;
/** Cheap gate for the job runner: at most every 5 minutes, and only on days when some zone is Mon/Tue. */
export async function maybeSendWeeklySummaries(now = new Date()) {
  if (![0, 1, 2, 3].includes(now.getUTCDay())) return;
  if (Math.abs(now.getTime() - lastCheck) < 5 * 60_000) return;
  lastCheck = now.getTime();
  await sendWeeklySummaries(now);
}
