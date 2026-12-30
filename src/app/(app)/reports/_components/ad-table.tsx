import Link from "next/link";
import { fmtPhone, money } from "@/components/ui";
import type { AdRow } from "@/lib/ad-source-rules";
import { CHART } from "./charts";
import { PanelHead } from "./panel-head";

/** One row per ad: what it brought, and what a booked job from it cost. */
export function AdTable({ rows, days, canEdit }: { rows: AdRow[]; days: number; canEdit: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const dash = <span className="text-faint">—</span>;
  const manage = canEdit ? <Link href="/integrations/ads" className="link text-[13px]">Manage ads</Link> : null;
  const head = "px-3 py-2.5 text-right";
  return (
    <section id="ads" className="panel scroll-mt-6" aria-labelledby="ads-h">
      <PanelHead id="ads-h" title="Which ads bring jobs" aside={<span className="flex items-center gap-4"><span className="num text-[13px] text-faint">Last {days} days</span>{manage}</span>} />
      {rows.length ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[14px]">
              <thead>
                <tr className="border-b border-line text-[13px] whitespace-nowrap text-faint [&>th]:font-normal">
                  <th scope="col" className="px-5 py-2.5">Ad</th>
                  <th scope="col" className={head}>Calls</th>
                  <th scope="col" className={head}>Leads</th>
                  <th scope="col" className={head}>Booked</th>
                  <th scope="col" className="w-[26%] px-3 py-2.5">Value</th>
                  <th scope="col" className="px-5 py-2.5 text-right">Ad cost per booked job</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {rows.map((r) => (
                  <tr key={r.key} className="hover:bg-paper">
                    <th scope="row" className="px-5 py-3" style={{ fontWeight: 400 }}>
                      <span className="block text-ink">{r.name}</span>
                      <span className="block text-[13px] text-faint">{r.phone ? <span className="num">{fmtPhone(r.phone)}</span> : "Website link"}</span>
                    </th>
                    <td className="num px-3 py-3 text-right text-ink">{r.calls ?? dash}</td>
                    <td className="num px-3 py-3 text-right text-ink">{r.leads}</td>
                    <td className="num px-3 py-3 text-right text-ink">{r.booked}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-3">
                        <svg className="block h-2 min-w-0 flex-1" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden>
                          <rect width="100" height="10" fill="#f5f2ea" />
                          {r.value > 0 ? <rect width={Math.max(1.5, (r.value / max) * 100)} height="10" fill={CHART.GREEN} /> : null}
                        </svg>
                        <span className="num w-[72px] text-right text-ink">{r.value ? money(r.value) : dash}</span>
                      </div>
                    </td>
                    <td className="num px-5 py-3 text-right">
                      {r.perJob != null ? <span className="text-ink">{money(r.perJob)}</span> : r.cost ? <span className="text-warning">{money(r.cost)}, no jobs yet</span> : dash}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-rule px-5 py-3 text-[12px] leading-5 text-faint">
            Calls include answered ones. A call your team answers becomes a lead here once someone adds the caller in ENQOR. Ad cost is the monthly cost you entered, counted by day since you added the ad here.
          </p>
        </>
      ) : (
        <p className="px-5 py-5 text-[15px] text-muted">
          Give each ad its own phone number or link to see which ones bring booked jobs.{" "}
          {canEdit ? <Link href="/integrations/ads" className="link">Set up ad tracking</Link> : null}
        </p>
      )}
    </section>
  );
}
