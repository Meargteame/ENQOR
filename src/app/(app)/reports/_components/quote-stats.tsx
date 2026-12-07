import Link from "next/link";
import { money } from "@/components/ui";
import { BarRows, CHART } from "./charts";
import { PanelHead } from "./panel-head";

export type QuoteFigures = {
  sent: number;
  accepted: number;
  declined: number;
  expired: number;
  open: number;
  wonValue: number;
  avgWon: number | null;
  /** Open quotes right now (any age): count and the lowest option of each. */
  pipelineCount: number;
  pipelineValue: number;
  /** Which option customers took when they had a choice. */
  mix: Array<{ key: string; label: string; value: number }>;
  reasons: Array<{ key: string; label: string; value: number }>;
};

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

/** Quote outcomes for quotes sent in the period, plus what's still waiting today. */
export function QuoteStats({ q, days }: { q: QuoteFigures; days: number }) {
  const decided = q.accepted + q.declined + q.expired;
  const mixTotal = q.mix.reduce((s, m) => s + m.value, 0);
  return (
    <section className="panel" aria-labelledby="quotes-r-h">
      <PanelHead
        id="quotes-r-h"
        title="Quotes"
        aside={
          <Link href="/quotes" className="text-[13px] text-data hover:underline">
            Open quotes →
          </Link>
        }
      />
      <div className="grid border-b border-line sm:grid-cols-3">
        <Figure label="Win rate" value={pct(q.accepted, decided)} hint={decided ? `${q.accepted} of ${decided} decided` : "Nothing decided yet"} />
        <Figure
          label="Won"
          value={money(q.wonValue)}
          hint={q.avgWon != null ? `Average ${money(q.avgWon)}` : "No quotes won yet"}
          className="border-t border-line sm:border-t-0 sm:border-l"
        />
        <Figure
          label="Waiting on an answer"
          value={money(q.pipelineValue)}
          hint={`${q.pipelineCount} open ${q.pipelineCount === 1 ? "quote" : "quotes"} today`}
          className="border-t border-line sm:border-t-0 sm:border-l"
        />
      </div>
      {q.sent ? (
        <div className="grid gap-x-10 gap-y-6 px-5 py-5 lg:grid-cols-2">
          <div>
            <h3 className="mb-3 text-[13px] text-muted">
              What happened to the <span className="num text-ink">{q.sent}</span> {q.sent === 1 ? "quote" : "quotes"} sent in the last {days} days
            </h3>
            <BarRows
              title="Quote outcomes"
              max={q.sent}
              rows={[
                { key: "acc", label: "Said yes", value: q.accepted, note: pct(q.accepted, q.sent), color: CHART.GREEN },
                { key: "dec", label: "Said no", value: q.declined, note: pct(q.declined, q.sent) },
                { key: "exp", label: "Expired", value: q.expired, note: pct(q.expired, q.sent), color: CHART.WAIT },
                { key: "open", label: "Still open", value: q.open, note: pct(q.open, q.sent) },
              ]}
            />
          </div>
          <div className="space-y-6">
            {mixTotal ? (
              <div>
                <h3 className="mb-3 text-[13px] text-muted">When there was a choice, they picked</h3>
                <BarRows
                  title="Option chosen"
                  max={mixTotal}
                  rows={q.mix.map((m) => ({ ...m, note: pct(m.value, mixTotal), color: m.key === "top" ? CHART.GREEN : undefined }))}
                />
              </div>
            ) : null}
            {q.reasons.length ? (
              <div>
                <h3 className="mb-3 text-[13px] text-muted">Why they said no</h3>
                <BarRows title="Decline reasons" max={Math.max(...q.reasons.map((r) => r.value))} rows={q.reasons} />
              </div>
            ) : null}
            {!mixTotal && !q.reasons.length ? (
              <p className="text-[13px] text-faint">Option choices and reasons for a no show up here once customers decide.</p>
            ) : null}
          </div>
        </div>
      ) : (
        <p className="px-5 py-5 text-[15px] text-muted">No quotes sent in the last {days} days.</p>
      )}
    </section>
  );
}

function Figure({ label, value, hint, className = "" }: { label: string; value: React.ReactNode; hint: string; className?: string }) {
  return (
    <div className={`px-5 py-4 ${className}`}>
      <div className="text-[13px] text-muted">{label}</div>
      <div className="num mt-1.5 text-[24px] leading-none tracking-[-0.02em] text-ink">{value}</div>
      <div className="mt-1.5 text-[12px] text-faint">{hint}</div>
    </div>
  );
}
