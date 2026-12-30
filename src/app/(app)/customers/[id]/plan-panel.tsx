import { SubmitButton } from "@/components/submit-button";
import { VISITS, addMonths, today } from "@/lib/plan-rules";
import { resolveSettings } from "@/lib/settings";
import type { Customer, Organization } from "@/lib/types";
import { isDue, renewsSoon, type PlanRow } from "@/lib/workflows/plans";
import { bookPlanVisitAction, endPlanAction, renewPlanAction, savePlanAction } from "../plans/actions";
import { day, priceOf, tuneUpNote, visitsOf } from "../plans/_shared";

/** The customer's maintenance plan: what they have, or a form to add one. */
export function PlanPanel({ customer, plan, org, stopped }: { customer: Customer; plan: PlanRow | null; org: Organization; stopped: boolean }) {
  const settings = resolveSettings(org.settings);
  const now = today(org.timezone);
  const due = plan ? isDue(plan, now, settings.plans.leadDays) : false;
  return (
    <section aria-labelledby="plan-h" className="rounded-[18px] bg-surface p-5 shadow-[0_0_0_1px_var(--color-line)]">
      <h2 id="plan-h" className="h2 scroll-mt-6">Maintenance plan</h2>
      {plan ? (
        <>
          <p className="mt-1 text-[15px] text-ink" style={{ fontWeight: 500 }}>{plan.name}</p>
          <p className="num text-[14px] text-muted">{[priceOf(plan), visitsOf(plan.visits_per_year)].filter(Boolean).join(", ")}</p>
          <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-[14px]">
            <dt className="text-muted">Next tune-up</dt>
            <dd className="num text-ink">{day(plan.next_visit_on)}<span className="block text-[13px] text-muted">{tuneUpNote(plan, { tz: org.timezone, due, reminders: settings.plans.remind, texting: settings.texting.live }).text}</span></dd>
            {plan.last_visit_on ? <><dt className="text-muted">Last tune-up</dt><dd className="num text-ink">{day(plan.last_visit_on)}</dd></> : null}
            <dt className="text-muted">{plan.renews_on < now ? "Ran out" : "Renews"}</dt>
            <dd className={`num ${plan.renews_on < now ? "text-negative" : "text-ink"}`}>{day(plan.renews_on)}</dd>
            <dt className="text-muted">Texts</dt>
            <dd className="text-ink">{stopped ? "They replied STOP" : plan.texts_ok_source ? `Agreed: ${plan.texts_ok_source}` : "Not agreed"}</dd>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            {plan.visit ? null : <form action={bookPlanVisitAction.bind(null, plan.id)}><SubmitButton className="btn-secondary btn-sm" pending="Opening…">Book visit</SubmitButton></form>}
            {renewsSoon(plan, now) ? <form action={renewPlanAction.bind(null, plan.id, plan.renews_on)}><SubmitButton className="btn-secondary btn-sm" pending="Saving…">Renewed for a year</SubmitButton></form> : null}
            <form action={endPlanAction.bind(null, plan.id)}><SubmitButton className="btn-secondary btn-sm" pending="Ending…" confirm="End this plan? They get no more tune-up reminders.">End plan</SubmitButton></form>
          </div>
          <details key={JSON.stringify([plan.name, plan.price, plan.billed, plan.visits_per_year, plan.started_on, plan.next_visit_on, plan.renews_on, plan.texts_ok_source])} className="mt-4 border-t border-line pt-3">
            <summary className="cursor-pointer text-[14px] text-ink">Change the plan</summary>
            <div className="mt-4"><PlanForm customer={customer} plan={plan} now={now} stopped={stopped} /></div>
          </details>
        </>
      ) : (
        <>
          <p className="mt-1 text-[14px] text-muted">Not on a plan. Add one and ENQOR tracks when their tune-ups are due.</p>
          <details className="mt-3">
            <summary className="btn-secondary btn-sm inline-flex cursor-pointer list-none [&::-webkit-details-marker]:hidden">Add a plan</summary>
            <div className="mt-4"><PlanForm customer={customer} plan={null} now={now} stopped={stopped} /></div>
          </details>
        </>
      )}
    </section>
  );
}

function PlanForm({ customer, plan, now, stopped }: { customer: Customer; plan: PlanRow | null; now: string; stopped: boolean }) {
  return (
    <form action={savePlanAction.bind(null, customer.id)} className="space-y-4">
      <div>
        <label htmlFor="pl-name" className="label">Plan name</label>
        <input id="pl-name" name="plan" required maxLength={40} defaultValue={plan?.name ?? "Maintenance plan"} className="input" />
        <p className="mt-1 text-[13px] text-faint">The reminder says “The tune-up on your … is due.”</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="pl-price" className="label">Price ($)</label>
          <input id="pl-price" name="price" inputMode="decimal" defaultValue={plan?.price ?? ""} placeholder="189" className="input" />
        </div>
        <div>
          <label htmlFor="pl-billed" className="label">Paid</label>
          <select id="pl-billed" name="billed" defaultValue={plan?.billed ?? "year"} className="input"><option value="year">Once a year</option><option value="month">Every month</option></select>
        </div>
        <div>
          <label htmlFor="pl-visits" className="label">Tune-ups</label>
          <select id="pl-visits" name="visits" defaultValue={plan?.visits_per_year ?? 2} className="input">{VISITS.map((v) => <option key={v.n} value={v.n}>{v.label}</option>)}</select>
        </div>
        <div>
          <label htmlFor="pl-next" className="label">Next tune-up due</label>
          <input id="pl-next" name="next" type="date" required defaultValue={plan?.next_visit_on ?? addMonths(now, 6)} className="input num" />
        </div>
        <div>
          <label htmlFor="pl-start" className="label">Started</label>
          <input id="pl-start" name="started" type="date" required defaultValue={plan?.started_on ?? now} className="input num" />
        </div>
        <div>
          <label htmlFor="pl-renews" className="label">Renews</label>
          <input id="pl-renews" name="renews" type="date" defaultValue={plan?.renews_on ?? ""} className="input num" />
          {plan ? null : <p className="mt-1 text-[13px] text-faint">Empty means one year after it started.</p>}
        </div>
      </div>
      {customer.phone && !stopped ? (
        <div>
          <label htmlFor="pl-how" className="label">How did they agree to texts about their plan?</label>
          <input id="pl-how" name="texts_how" maxLength={200} defaultValue={plan?.texts_ok_source ?? ""} placeholder="Signed our plan agreement, June 2025" className="input" />
          <p className="mt-1 text-[13px] text-faint">Leave empty if they didn’t. They’ll be reminded by email{customer.email ? "" : ", once you add their address"}.</p>
        </div>
      ) : null}
      <SubmitButton className="btn-primary btn-sm" pending="Saving…">{plan ? "Save changes" : "Add plan"}</SubmitButton>
    </form>
  );
}
