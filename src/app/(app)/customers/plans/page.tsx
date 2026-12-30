import Link from "next/link";
import type { Metadata } from "next";
import { SubmitButton } from "@/components/submit-button";
import { EmptyState, PageHeader, SegmentedLinks, StatTiles, fmtPhone, money } from "@/components/ui";
import { LEAD_DAYS, addDays, reminderText, today, yearlyValue } from "@/lib/plan-rules";
import { resolveSettings } from "@/lib/settings";
import { isDue, openPlans, renewsSoon } from "@/lib/workflows/plans";
import { bookPlanVisitAction, renewPlanAction, saveReminders } from "./actions";
import { day, plansPage, priceOf, tuneUpNote, visitsOf } from "./_shared";

export const metadata: Metadata = { title: "Maintenance plans" };
const SHOWN = 300;
const n = (x: number) => x.toLocaleString("en-US");

export default async function PlansPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { ctx, denied } = await plansPage();
  if (denied) return denied;
  const { org, membership } = ctx;
  const settings = resolveSettings(org.settings);
  const { remind, leadDays } = settings.plans;
  const now = today(org.timezone);
  const all = await openPlans(org.id);
  const due = all.filter((p) => isDue(p, now, leadDays));
  const renewing = all.filter((p) => renewsSoon(p, now)).sort((a, b) => a.renews_on.localeCompare(b.renews_on));
  const { show: asked } = await searchParams;
  const show = asked === "all" || asked === "renewing" ? asked : "due";
  const rows = show === "all" ? all : show === "renewing" ? renewing : due;
  const late = due.filter((p) => p.next_visit_on < now).length;
  const example = all[0];

  return (
    <div>
      <PageHeader
        title="Maintenance plans"
        crumb={<Link href="/customers" className="link">Customers</Link>}
        finding="Who is on a plan, whose tune-up is due, and whose plan is up for renewal."
        actions={<Link href="/customers/plans/new" className="btn-primary btn-sm">Add a plan</Link>}
      />
      <div className="space-y-8">
        <StatTiles
          items={[
            { label: "On a plan", tone: "new", value: n(all.length), hint: all.length === 1 ? "customer" : "customers" },
            { label: "Worth a year", tone: "money", value: money(all.reduce((s, p) => s + yearlyValue(p), 0)), hint: "At today’s prices" },
            { label: "Tune-ups due", tone: due.length ? "wait" : "calm", value: n(due.length), hint: late ? `${n(late)} past the date` : `Next ${leadDays} days, none booked` },
            { label: "Renewals", tone: renewing.length ? "repeat" : "calm", value: n(renewing.length), hint: "In the next 30 days, or past" },
          ]}
        />
        {all.length ? (
          <section aria-label="Plans" className="space-y-4">
            <SegmentedLinks
              label="Which plans"
              items={[
                { href: "/customers/plans", label: `Due (${n(due.length)})`, active: show === "due" },
                { href: "/customers/plans?show=renewing", label: `Renewing (${n(renewing.length)})`, active: show === "renewing" },
                { href: "/customers/plans?show=all", label: `All (${n(all.length)})`, active: show === "all" },
              ]}
            />
            {rows.length ? (
              <ul className="divide-y divide-rule overflow-hidden rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
                {rows.slice(0, SHOWN).map((p) => {
                  const dueNow = isDue(p, now, leadDays);
                  const note = tuneUpNote(p, { tz: org.timezone, due: dueNow, reminders: remind, texting: settings.texting.live });
                  const past = p.next_visit_on < now && !p.visit;
                  return (
                    <li key={p.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
                      <div className="min-w-0 flex-1 basis-[210px]">
                        <Link href={`/customers/${p.customer_id}`} className="block truncate text-[15px] text-ink hover:underline" style={{ fontWeight: 500 }}>
                          {p.customer.name || fmtPhone(p.customer.phone) || p.customer.email || "Unknown"}
                        </Link>
                        <span className="block text-[13px] text-muted">{[p.name, priceOf(p), visitsOf(p.visits_per_year)].filter(Boolean).join(" · ")}</span>
                      </div>
                      <div className="min-w-0 flex-1 basis-[230px]">
                        {show === "renewing" ? (
                          <>
                            <span className={`num block text-[14px] ${p.renews_on < now ? "text-negative" : "text-ink"}`}>{p.renews_on < now ? "Ran out" : "Renews"} {day(p.renews_on)}</span>
                            <span className="num block text-[13px] text-muted">{fmtPhone(p.customer.phone) || p.customer.email || "No contact details"}</span>
                          </>
                        ) : (
                          <>
                            <span className={`num block text-[14px] ${past ? "text-negative" : "text-ink"}`}>Tune-up due {day(p.next_visit_on)}</span>
                            <span className={`num block text-[13px] ${note.tone === "good" ? "text-positive" : note.tone === "call" ? "text-ink" : "text-muted"}`}>{note.text}</span>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {p.customer.phone && show !== "all" ? <a href={`tel:${p.customer.phone}`} className="btn-secondary btn-sm" aria-label={`Call ${p.customer.name ?? fmtPhone(p.customer.phone)}`}>Call</a> : null}
                        {show === "renewing" ? (
                          <form action={renewPlanAction.bind(null, p.id, p.renews_on)}><SubmitButton className="btn-secondary btn-sm" pending="Saving…" confirm="Mark this plan as renewed for another year?">Renewed</SubmitButton></form>
                        ) : dueNow ? (
                          <form action={bookPlanVisitAction.bind(null, p.id)}><SubmitButton className="btn-secondary btn-sm" pending="Opening…">Book visit</SubmitButton></form>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState title={show === "renewing" ? "No renewals in the next 30 days" : "No tune-ups to book"}>{show === "renewing" ? "Plans show here a month before they run out." : `Plans show here ${leadDays} days before a tune-up, until a visit is on the schedule.`}</EmptyState>
            )}
            {rows.length > SHOWN ? <p className="text-[13px] text-faint">Showing the first {SHOWN} of {n(rows.length)}. The rest appear as these are booked.</p> : null}
          </section>
        ) : (
          <EmptyState title="No plans yet" action={<Link href="/customers/plans/new" className="btn-primary btn-sm">Add a plan</Link>}>Add the customers who already pay you for yearly tune-ups, and ENQOR keeps track of who is due.</EmptyState>
        )}

        <section aria-labelledby="rem-h" className="max-w-[720px] rounded-[18px] bg-surface p-5 shadow-[0_0_0_1px_var(--color-line)]">
          <h2 id="rem-h" className="h2">Tune-up reminders</h2>
          <p className="mt-1 text-[14px] text-muted">One message per tune-up, in your opening hours. It goes by text to customers who agreed to texts about their plan, and by email to the rest.</p>
          <form action={saveReminders} className="mt-4 space-y-4">
            <fieldset disabled={membership.role === "staff"} className="min-w-0 space-y-4">
              <label className="flex items-center gap-2.5 text-[14px] text-ink"><input type="checkbox" name="remind" defaultChecked={remind} /> Send reminders</label>
              <div>
                <label htmlFor="lead-days" className="label">How early</label>
                <select id="lead-days" name="lead_days" defaultValue={leadDays} className="input sm:w-60">{LEAD_DAYS.map((d) => <option key={d} value={d}>{d} days before it’s due</option>)}</select>
              </div>
              <div>
                <span className="label">What the text says</span>
                <p className="rounded-[12px] bg-paper px-4 py-3 text-[14px] text-ink">{reminderText(org.name, example?.name ?? "Comfort Club plan", example?.customer.name ?? "Dana")}</p>
              </div>
              {membership.role === "staff" ? <p className="text-[13px] text-faint">Only owners and admins can change this.</p> : <SubmitButton className="btn-secondary btn-sm" pending="Saving…">Save</SubmitButton>}
            </fieldset>
          </form>
          {remind && all.length ? <p className="num mt-4 text-[13px] text-muted">Tune-ups due by {day(addDays(now, leadDays))} are being reminded now, a few a minute.</p> : null}
        </section>
      </div>
    </div>
  );
}
