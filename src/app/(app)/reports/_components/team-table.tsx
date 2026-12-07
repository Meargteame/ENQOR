import { fmtDuration, money } from "@/components/ui";
import { AssigneeAvatar, type Person } from "../../leads/_components/shared";
import { CHART } from "./charts";
import { PanelHead } from "./panel-head";

export type TeamRow = {
  key: string;
  person: Person | null;
  name: string;
  leads: number;
  medianReach: number | null;
  touches: number;
  quotes: number;
  booked: number;
  bookedValue: number;
  tasksDone: number;
  tasksOverdue: number;
};

/** One row per teammate: what they were given, how fast they got there, and what came of it. */
export function TeamTable({ rows, days, target }: { rows: TeamRow[]; days: number; target: number }) {
  const maxValue = Math.max(1, ...rows.map((r) => r.bookedValue));
  const dash = <span className="text-faint">—</span>;
  return (
    <section className="panel" aria-labelledby="team-r-h">
      <PanelHead id="team-r-h" title="By teammate" aside={<span className="num text-[13px] text-faint">Leads assigned in the last {days} days</span>} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-[14px]">
          <thead>
            <tr className="border-b border-line text-[13px] whitespace-nowrap text-faint">
              <th scope="col" className="px-5 py-2.5" style={{ fontWeight: 400 }}>Teammate</th>
              <th scope="col" className="px-3 py-2.5 text-right" style={{ fontWeight: 400 }}>Leads</th>
              <th scope="col" className="px-3 py-2.5 text-right" style={{ fontWeight: 400 }}>Median to reach</th>
              <th scope="col" className="px-3 py-2.5 text-right" style={{ fontWeight: 400 }}>Calls &amp; texts</th>
              <th scope="col" className="px-3 py-2.5 text-right" style={{ fontWeight: 400 }}>Quotes sent</th>
              <th scope="col" className="w-[24%] px-3 py-2.5" style={{ fontWeight: 400 }}>Booked</th>
              <th scope="col" className="px-5 py-2.5 text-right" style={{ fontWeight: 400 }}>Follow-ups done</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {rows.map((r) => {
              const slow = r.medianReach != null && r.medianReach > target;
              return (
                <tr key={r.key} className="hover:bg-paper">
                  <th scope="row" className="px-5 py-3" style={{ fontWeight: 400 }}>
                    <span className="flex items-center gap-2.5">
                      <AssigneeAvatar person={r.person} size={24} showEmpty />
                      <span className={`truncate ${r.person ? "text-ink" : "text-muted"}`}>{r.name}</span>
                    </span>
                  </th>
                  <td className="num px-3 py-3 text-right text-ink">{r.leads || dash}</td>
                  <td className="num px-3 py-3 text-right">
                    {r.medianReach == null ? (
                      dash
                    ) : (
                      <span className={`inline-flex items-center gap-1.5 ${slow ? "text-warning" : "text-ink"}`}>
                        {slow ? <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-wait" /> : null}
                        {fmtDuration(r.medianReach)}
                        {slow ? <span className="sr-only">(slower than the target)</span> : null}
                      </span>
                    )}
                  </td>
                  <td className="num px-3 py-3 text-right text-ink">{r.person ? r.touches || dash : dash}</td>
                  <td className="num px-3 py-3 text-right text-ink">{r.person ? r.quotes || dash : dash}</td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-3">
                      <span className="num w-6 text-right text-ink">{r.booked}</span>
                      <svg className="block h-2 min-w-0 flex-1" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label={`${r.name}: ${money(r.bookedValue)} booked`}>
                        <title>{`${r.name}: ${r.booked} booked, ${money(r.bookedValue)}`}</title>
                        <rect x="0" y="0" width="100" height="10" rx="1" ry="3" fill="#f5f2ea" />
                        {r.bookedValue > 0 ? <rect x="0" y="0" width={Math.max(1.5, (r.bookedValue / maxValue) * 100)} height="10" rx="1" ry="3" fill={CHART.GREEN} /> : null}
                      </svg>
                      <span className="num w-[72px] text-right text-[13px] text-muted">{r.bookedValue ? money(r.bookedValue) : ""}</span>
                    </div>
                  </td>
                  <td className="num px-5 py-3 text-right">
                    {r.person ? (
                      <>
                        <span className="text-ink">{r.tasksDone}</span>
                        {r.tasksOverdue ? (
                          <span className="ml-2 inline-flex h-5 items-center rounded-full bg-negative-bg px-1.5 text-[11px] text-negative" style={{ fontWeight: 500 }}>
                            {r.tasksOverdue} overdue
                          </span>
                        ) : null}
                      </>
                    ) : (
                      dash
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-rule px-5 py-3 text-[12px] leading-5 text-faint">
        Median to reach: from the enquiry to the first call, text or email from a person, for leads assigned to them (amber when slower than the{" "}
        {fmtDuration(target)} target). Calls, texts and quotes count what each person did in the period, on any lead.
      </p>
    </section>
  );
}
