import { SubmitButton } from "@/components/submit-button";
import { money } from "@/components/ui";
import { CHART } from "./charts";
import { PanelHead } from "./panel-head";

type Act = (fd: FormData) => void | Promise<void>;

/**
 * Recovered revenue against what ENQOR cost over the same days. The cost is whatever the owner
 * enters (we never assume a price). Two labelled bars on one scale.
 */
export function RoiCard({
  days,
  recovered,
  jobs,
  monthlyCost,
  canEdit,
  save,
}: {
  days: number;
  recovered: number;
  jobs: number;
  monthlyCost: number | null;
  canEdit: boolean;
  save: Act;
}) {
  const cost = monthlyCost != null ? (monthlyCost * days) / 30 : null;
  const top = Math.max(1, recovered, cost ?? 0);
  // No ratio until something has been recovered: "0.0×" says nothing useful.
  const ratio = cost && recovered > 0 ? recovered / cost : null;
  const rows = [
    { key: "rec", label: "Recovered by follow-up", value: recovered, color: CHART.GREEN, note: `${jobs} ${jobs === 1 ? "job" : "jobs"}` },
    ...(cost != null ? [{ key: "cost", label: "What ENQOR cost", value: cost, color: CHART.QUIET, note: `${money(monthlyCost)}/month` }] : []),
  ];

  return (
    <section className="panel flex flex-col" aria-labelledby="roi-h">
      <PanelHead id="roi-h" title="Return on ENQOR" aside={<span className="num text-[13px] text-faint">Last {days} days</span>} />
      <div className="flex flex-1 flex-col px-5 py-4">
        <div className="num text-[34px] leading-none tracking-[-0.02em] text-ink" style={{ fontWeight: 400 }}>
          {ratio != null ? (ratio >= 10 ? `${Math.round(ratio)}×` : `${ratio.toFixed(1)}×`) : money(recovered)}
        </div>
        <p className="mt-1.5 text-[13px] text-muted">
          {ratio != null
            ? ratio >= 1
              ? "what it cost, recovered in booked jobs"
              : "of its cost recovered so far"
            : recovered > 0
              ? "recovered in booked jobs"
              : "recovered by follow-up in this period so far"}
        </p>

        <ul className="mt-4 space-y-3">
          {rows.map((r) => (
            <li key={r.key}>
              <div className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="text-ink">{r.label}</span>
                <span className="num text-ink">
                  {money(r.value)}
                  <span className="ml-1.5 text-[12px] text-faint">{r.note}</span>
                </span>
              </div>
              <svg className="mt-1.5 block h-2.5 w-full" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label={`${r.label}: ${money(r.value)}`}>
                <title>{`${r.label}: ${money(r.value)}`}</title>
                <rect x="0" y="0" width="100" height="10" rx="1" ry="2.5" fill="#f5f2ea" />
                {r.value > 0 ? <rect x="0" y="0" width={Math.max(1, (r.value / top) * 100)} height="10" rx="1" ry="2.5" fill={r.color} /> : null}
              </svg>
            </li>
          ))}
        </ul>

        {canEdit ? (
          <form action={save} className="mt-4 flex flex-wrap items-end gap-2 border-t border-rule pt-3">
            <label className="min-w-0 flex-1 text-[13px] text-muted" htmlFor="roi-cost">
              {monthlyCost == null ? "Add what you pay for ENQOR to see the return" : "What you pay for ENQOR"}
              <span className="relative mt-1 block">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[14px] text-faint" aria-hidden>
                  $
                </span>
                <input
                  id="roi-cost"
                  name="monthly_cost"
                  inputMode="decimal"
                  defaultValue={monthlyCost ?? ""}
                  placeholder="per month"
                  className="input num w-full pl-6"
                />
              </span>
            </label>
            <SubmitButton className="btn-secondary btn-sm" pending="Saving…">
              Save
            </SubmitButton>
          </form>
        ) : monthlyCost == null ? (
          <p className="mt-4 border-t border-rule pt-3 text-[13px] text-faint">An owner can add what you pay for ENQOR to show the return.</p>
        ) : null}
        <p className="mt-3 text-[12px] leading-5 text-faint">Counts only jobs from a missed call, or where the customer answered an automatic message and then booked.</p>
      </div>
    </section>
  );
}

/** Weekly email: on/off, who gets it, and a preview sent to yourself. */
export function SummaryCard({
  enabled,
  recipients,
  canEdit,
  toggle,
  preview,
  lastSent,
}: {
  enabled: boolean;
  recipients: number;
  canEdit: boolean;
  toggle: Act;
  preview: Act;
  lastSent: string | null;
}) {
  return (
    <section className="panel" aria-labelledby="weekly-h">
      <div className="flex items-start gap-3 px-5 py-4">
        <span aria-hidden className="grid h-8 w-8 flex-none place-items-center rounded-[9px] bg-[#e4f4ea] text-[#0b6b34]">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="1.75" y="3.25" width="12.5" height="9.5" rx="1.75" />
            <path d="m2.5 4.25 5.5 4.25 5.5-4.25" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="weekly-h" className="flex flex-wrap items-center gap-2 text-[15px] text-ink" style={{ fontWeight: 600 }}>
            Weekly email
            <span
              className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] ${enabled ? "bg-positive-bg text-positive" : "bg-raised text-muted"}`}
              style={{ fontWeight: 500 }}
            >
              {enabled ? "On" : "Off"}
            </span>
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">
            {enabled
              ? `Monday at 8 AM to ${recipients} ${recipients === 1 ? "owner or admin" : "owners and admins"} with email alerts on.`
              : "Last week's numbers by email every Monday morning."}
            {lastSent ? ` Last sent ${lastSent}.` : ""}
          </p>
          {canEdit ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <form action={preview}>
                <SubmitButton className="btn-secondary btn-sm" pending="Sending…">
                  Email me a preview
                </SubmitButton>
              </form>
              <form action={toggle}>
                <input type="hidden" name="enabled" value={enabled ? "off" : "on"} />
                <SubmitButton className="h-8 rounded-full px-3 text-[13px] text-muted hover:bg-paper hover:text-ink" pending="Saving…">
                  {enabled ? "Turn off" : "Turn on"}
                </SubmitButton>
              </form>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
