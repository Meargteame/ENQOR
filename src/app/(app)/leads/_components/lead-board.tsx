import Link from "next/link";
import { money, timeAgo } from "@/components/ui";
import { LEAD_STATUSES, SERVICE_LABEL, SOURCE_LABEL, STATUS_LABEL, type Lead, type LeadStatus } from "@/lib/types";
import { AssigneeAvatar, LeadAvatar, ServiceIcon, ageMs, isWaiting, leadName, targetMs, type People } from "./shared";

const PER_COLUMN = 30;

const DOT: Record<LeadStatus, string> = {
  new: "bg-wait",
  contacted: "bg-ink",
  qualified: "bg-seafoam",
  quote_sent: "bg-[#8b6fd6]",
  booked: "bg-positive",
  lost: "bg-control",
};

/** Soft column tint per stage, matching the status badge colours. */
const TINT: Record<LeadStatus, string> = {
  new: "bg-[#fbf3e8]",
  contacted: "bg-paper",
  qualified: "bg-[#eef3fc]",
  quote_sent: "bg-[#f4f0fc]",
  booked: "bg-[#ebf6ef]",
  lost: "bg-paper",
};

/** The value worth showing on a card: the job for booked work, otherwise the quote. */
const cardValue = (l: Lead) => (l.status === "booked" ? (l.job_value ?? l.quote_amount) : l.quote_amount);

export type ColumnTotals = Partial<Record<LeadStatus, { count: number; value: number }>>;

/** One tinted column per stage with small white cards, horizontally scrollable on narrow screens. */
export function LeadBoard({
  leads,
  totals,
  now,
  slaMinutes,
  q,
  people,
}: {
  people: People;
  leads: Lead[];
  totals: ColumnTotals;
  now: number;
  slaMinutes: number;
  q?: string;
}) {
  const byStatus = new Map<LeadStatus, Lead[]>(LEAD_STATUSES.map((s) => [s, []]));
  for (const l of leads) byStatus.get(l.status)?.push(l);

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
      <div className="grid min-w-[1080px] grid-cols-6 items-start gap-2.5">
        {LEAD_STATUSES.map((s) => {
          const items = byStatus.get(s) ?? [];
          const count = q ? items.length : (totals[s]?.count ?? items.length);
          const value = s === "quote_sent" || s === "booked" ? (totals[s]?.value ?? 0) : null;
          return (
            <section key={s} aria-labelledby={`col-${s}`} className={`flex min-w-0 flex-col rounded-[16px] ${TINT[s]}`}>
              <header className="flex min-h-[3.25rem] flex-col justify-center px-3.5 pt-3 pb-1">
                <h3 id={`col-${s}`} className="flex items-center gap-2 text-[13px] whitespace-nowrap text-ink" style={{ fontWeight: 500 }}>
                  <span aria-hidden="true" className={`inline-block h-2 w-2 flex-none rounded-full ${DOT[s]}`} />
                  {STATUS_LABEL[s]}
                  <span className="num text-faint" style={{ fontWeight: 400 }}>{count}</span>
                </h3>
                {value !== null ? (
                  <span className={`num mt-0.5 pl-4 text-[12px] ${s === "booked" && value ? "text-data" : "text-faint"}`}>
                    {money(value)} {s === "booked" ? "booked" : "quoted"}
                  </span>
                ) : null}
              </header>

              {items.length ? (
                <ul className="flex flex-col gap-2 p-2">
                  {items.slice(0, PER_COLUMN).map((l) => {
                    const waiting = isWaiting(l);
                    const late = waiting && ageMs(l.created_at, now) > targetMs(l, slaMinutes);
                    const v = cardValue(l);
                    return (
                      <li key={l.id}>
                        <Link
                          href={`/leads/${l.id}`}
                          className="group block rounded-[12px] bg-white p-3 shadow-[0_0_0_1px_var(--color-line)] transition-shadow hover:shadow-[0_0_0_1px_var(--color-line),0_4px_12px_-6px_rgb(37_37_37/0.18)]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <LeadAvatar lead={l} size={26} badge={false} />
                            <span className="min-w-0 flex-1 truncate text-[14px] leading-5 text-ink group-hover:underline" style={{ fontWeight: 500 }}>
                              {leadName(l)}
                            </span>
                            {l.assigned_to ? <AssigneeAvatar person={people[l.assigned_to]} size={20} /> : null}
                            {l.urgency === "emergency" ? (
                              <span title="Urgent" className="inline-block h-2 w-2 flex-none rounded-full bg-negative">
                                <span className="sr-only">Urgent</span>
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-2.5 flex items-center justify-between gap-2 text-[12.5px]">
                            <span className="flex min-w-0 items-center gap-1.5 text-muted">
                              <ServiceIcon type={l.service_type} className="text-faint" />
                              <span className="truncate">{SERVICE_LABEL[l.service_type]}</span>
                              <span className="sr-only"> · {SOURCE_LABEL[l.source]}</span>
                            </span>
                            {v !== null && v !== undefined ? (
                              <span className={`num flex-none rounded-full px-2 leading-5 ${l.status === "booked" ? "bg-positive-bg text-positive" : "bg-raised text-ink"}`} style={{ fontWeight: 500 }}>
                                {money(v)}
                              </span>
                            ) : (
                              <span className={`num flex-none text-[12px] ${late ? "text-negative" : waiting ? "text-warning" : "text-faint"}`}>{timeAgo(l.created_at)}</span>
                            )}
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                  {items.length > PER_COLUMN || count > items.length ? (
                    <li>
                      <Link href={`/leads?status=${s}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className="block px-1 py-1.5 text-[13px] text-muted hover:text-ink">
                        View all {count} in the list
                      </Link>
                    </li>
                  ) : null}
                </ul>
              ) : (
                <div className="m-2 rounded-[12px] border border-dashed border-control px-3 py-6 text-center text-[13px] text-faint">
                  {q ? "No matches" : "Nothing here"}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
