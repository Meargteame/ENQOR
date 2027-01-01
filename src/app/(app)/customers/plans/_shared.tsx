import Link from "next/link";
import { LockedPage } from "@/components/locked";
import { hasFeature } from "@/lib/plan-gates";
import { EmptyState, PageHeader, money } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { VISITS, today, type Plan } from "@/lib/plan-rules";
import { plansReady, reminderRoute, type PlanRow } from "@/lib/workflows/plans";

export const day = (d: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(d));
const inTz = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(new Date(iso));
export const priceOf = (p: Pick<Plan, "price" | "billed">) => (p.price === null ? null : `${money(Number(p.price))} a ${p.billed}`);
export const visitsOf = (n: number) => VISITS.find((v) => v.n === n)?.label ?? `${n} a year`;

/** People who may edit customers, and only once the tables exist. */
export async function plansPage() {
  const ctx = await requireMember();
  if (!hasFeature(ctx.org, "maintenancePlans")) return { ctx, denied: <LockedPage title="Maintenance plans" feature="maintenancePlans" /> };
  const allowed = ctx.perms.editCustomers;
  if (allowed && (await plansReady(ctx.org.id))) return { ctx, denied: null };
  return {
    ctx,
    denied: (
      <div>
        <PageHeader title="Maintenance plans" crumb={<Link href="/customers" className="link">Customers</Link>} />
        <EmptyState title={allowed ? "Maintenance plans aren’t switched on yet" : "You can’t open maintenance plans"}>{allowed ? "Ask ENQOR support to switch them on." : "Ask an owner or admin for access to customer records."}</EmptyState>
      </div>
    ),
  };
}

/** What has happened about the next tune-up, in a few words, and whether a person needs to call. */
export function tuneUpNote(p: PlanRow, o: { tz: string; due: boolean; reminders: boolean; texting: boolean }): { text: string; tone: "good" | "call" | "plain" } {
  if (p.visit) return { text: `Visit booked for ${inTz(p.visit, o.tz)}`, tone: "good" };
  const r = p.reminder;
  if (r?.status === "failed") return { text: "The reminder didn’t arrive, so call them", tone: "call" };
  if (r?.sent_at) {
    const sent = `${r.channel === "sms" ? "Texted" : "Emailed"} ${inTz(r.sent_at, o.tz)}`;
    if (r.answer === "reply") return { text: `${sent}, and they replied`, tone: "call" };
    if (r.answer === "no") return { text: `${sent}. They said not now`, tone: "plain" };
    if (r.answer === "stop") return { text: `${sent}. They opted out of texts`, tone: "call" };
    return { text: `${sent}, no answer yet`, tone: "plain" };
  }
  if (p.renews_on < today(o.tz)) return { text: "Not reminded: the plan ran out", tone: o.due ? "call" : "plain" };
  const route = reminderRoute(p, o.texting);
  if ("why" in route) return { text: `Call them: ${route.why}`, tone: o.due ? "call" : "plain" };
  if (!o.reminders) return { text: "Not reminded: reminders are off", tone: "plain" };
  return { text: `${o.due ? "Reminder goes out soon" : "Reminder will go"} by ${route.channel === "sms" ? "text" : "email"}`, tone: "plain" };
}
