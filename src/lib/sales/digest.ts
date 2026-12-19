/**
 * Morning email to the operator: follow-ups due, overdue, pilots ending. Called by the every-minute
 * cron; sends once a day, at or after `digest_hour` in the operator's timezone.
 */
import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { operatorEmails } from "@/lib/ops";
import { sendEmail } from "@/lib/integrations/email";
import { listCompanies, activitiesSince, getSettings } from "./data";
import { addDays, digestText, dueState, localDate, localHour } from "./model";

export async function buildDigest(now = new Date()) {
  const s = await getSettings();
  const today = localDate(now, s.timezone);
  const companies = await listCompanies();
  const yesterday = addDays(today, -1);
  const acts = await activitiesSince(new Date(now.getTime() - 3 * 864e5).toISOString());
  const sentYesterday = acts.filter((a) => (a.type === "email" || a.type === "followup") && localDate(new Date(a.at), s.timezone) === yesterday).length;
  return digestText({
    today,
    late: companies.filter((c) => dueState(c, today) === "late").sort((a, b) => (a.next_date ?? "").localeCompare(b.next_date ?? "")),
    dueToday: companies.filter((c) => dueState(c, today) === "today"),
    pilotsEnding: companies.filter((c) => c.stage === "pilot" && c.pilot_end && c.pilot_end <= addDays(today, 5)),
    toContact: companies.filter((c) => c.stage === "prospect").length,
    dailyGoal: s.daily_goal,
    sentYesterday,
    link: `${env.baseUrl()}/crm/today`,
  });
}

/** Returns what happened, for the cron's JSON. Claims the day first so two overlapping runs can't both send. */
export async function runSalesDigest(now = new Date()): Promise<"sent" | "off" | "not-yet" | "already" | "no-recipient"> {
  const s = await getSettings();
  if (!s.morning_email) return "off";
  const today = localDate(now, s.timezone);
  if (s.last_digest_on === today) return "already";
  if (localHour(now, s.timezone) < s.digest_hour) return "not-yet";
  const to = operatorEmails();
  if (!to.length) return "no-recipient";
  // Only the run that moves last_digest_on to today sends.
  const claim = adminDb().from("sales_settings").update({ last_digest_on: today }).eq("id", 1);
  const { data, error } = await (s.last_digest_on ? claim.eq("last_digest_on", s.last_digest_on) : claim.is("last_digest_on", null)).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) return "already";
  const mail = await buildDigest(now);
  if (!mail) return "sent";
  for (const addr of to) await sendEmail({ to: addr, subject: mail.subject, text: mail.text });
  return "sent";
}
