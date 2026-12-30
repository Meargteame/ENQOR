/** Pure rules for maintenance plans (no database, no network). Dates are plain "YYYY-MM-DD" days. */
import { cleanName, firstName } from "@/lib/workflows/rules";

export type Plan = {
  id: string; org_id: string; customer_id: string; name: string; price: number | null; billed: "year" | "month"; visits_per_year: number;
  started_on: string; renews_on: string; next_visit_on: string; last_visit_on: string | null;
  texts_ok_at: string | null; texts_ok_source: string | null; ended_at: string | null; created_at: string;
};
export type PlanReminder = {
  id: string; org_id: string; plan_id: string; customer_id: string; due_on: string; channel: "sms" | "email"; to_addr: string;
  status: "sending" | "retry" | "sent" | "failed"; reason: string | null; attempts: number; claimed_at: string; sent_at: string | null;
  provider_id: string | null; answer: "reply" | "no" | "stop" | null;
};

export const VISITS = [
  { n: 1, label: "Once a year" },
  { n: 2, label: "Twice a year" },
  { n: 4, label: "4 times a year" },
  { n: 12, label: "Every month" },
] as const;
export const LEAD_DAYS = [7, 14, 30] as const;
/** Older than this, a tune-up is a conversation, not a reminder: catching up on old records must not message people. */
export const TOO_LATE_DAYS = 60;
export const RENEW_SOON_DAYS = 30;

const DAY = 86_400_000;
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export const today = (tz: string, at = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
/** Same day of the month, or the month's last day when it has no such day. */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
  return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate()))).toISOString().slice(0, 10);
}
export const monthsBetweenVisits = (visitsPerYear: number) => Math.max(1, Math.round(12 / visitsPerYear));

/**
 * The next tune-up after one is done. It keeps the season (a spring visit done late is still followed by the
 * fall one). A visit long before the due date is an extra one, so the plan stays as it is: null.
 */
export function nextAfterVisit(due: string, done: string, visitsPerYear: number): string | null {
  const step = monthsBetweenVisits(visitsPerYear);
  if (Date.parse(due) - Date.parse(done) > (step * 30.4 * DAY) / 2) return null;
  for (let i = 1; i <= 240; i++) {
    const next = addMonths(due, i * step);
    if (next > done) return next;
  }
  return addMonths(done, step);
}

/** One more year, counted from the renewal date, or from today when that's long past. */
export const nextRenewal = (renews: string, now: string) => {
  const next = addMonths(renews, 12);
  return next > now ? next : addMonths(now, 12);
};

export const yearlyValue = (p: Pick<Plan, "price" | "billed">) => Number(p.price ?? 0) * (p.billed === "month" ? 12 : 1);

const plain = (s: string) => s.replace(/\s+/g, " ").trim().replace(/^Maintenance plan$/, "maintenance plan");
export const reminderText = (company: string, plan: string, name: string | null) =>
  `Hi ${firstName(cleanName(name))}, ${company} here. The tune-up on your ${plain(plan)} is due. Reply YES and we'll call to book it. Reply STOP to opt out.`;

export function reminderEmail(company: string, plan: string, name: string | null, callUs: string | null) {
  return {
    subject: `Time for your tune-up: ${company}`,
    text: `Hi ${firstName(cleanName(name))},\n\nThe next tune-up on your ${plain(plan)} with ${company} is due.\n\n${callUs ? `Call us at ${callUs} to pick a time.` : "Reply to this email and we'll call to book it."}\n\n${company}\n\nYou're getting this because you have a maintenance plan with us.`,
  };
}
