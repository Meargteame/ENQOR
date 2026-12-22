import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { getSettings, listCompanies } from "@/lib/sales/data";
import { SETUP_STEPS, daysBetween, localDate } from "@/lib/sales/model";
import { EmptyState, PageHeader, StatTiles, money } from "@/components/ui";
import { Panel, fmtDay } from "../_components/bits";

export const dynamic = "force-dynamic";

export default async function CrmCustomers() {
  await requireOperator();
  const [s, all] = await Promise.all([getSettings(), listCompanies()]);
  const today = localDate(new Date(), s.timezone);
  const pilots = all.filter((c) => c.stage === "pilot").sort((a, b) => (a.pilot_end ?? "9").localeCompare(b.pilot_end ?? "9"));
  const paying = all.filter((c) => c.stage === "paying").sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
  const mrr = [...paying, ...pilots.filter((c) => c.paid_since)].reduce((n, c) => n + (c.price ?? 0), 0);
  const won = all.filter((c) => c.stage === "paying").length;
  const triedPilot = all.filter((c) => c.pilot_start).length;
  const setupDone = (c: (typeof all)[number]) => SETUP_STEPS.filter(([k]) => c.setup?.[k]).length;

  return (
    <>
      <PageHeader title="Customers" finding="Clients in their first month, and everyone after it." />
      <StatTiles
        items={[
          { label: "Monthly revenue", value: money(mrr), tone: "money" },
          { label: "After the first month", value: paying.length, tone: "calm" },
          { label: "In their first month", value: pilots.length, tone: "wait" },
          { label: "Stayed after month one", value: triedPilot ? `${Math.round((won / triedPilot) * 100)}%` : "—", hint: `${won} of ${triedPilot}`, tone: "repeat" },
        ]}
      />

      <div className="mt-6 grid gap-5">
        <Panel title="First month" aside="Paid up front. The 30 days count from live texting">
          {pilots.length ? (
            <Table
              head={["Company", "Day", "Ends", "Missed calls / wk before", "Job value", "Setup", "Result"]}
              rows={pilots.map((c) => {
                const day = c.pilot_start ? Math.max(0, daysBetween(c.pilot_start, today)) + 1 : null;
                const left = c.pilot_end ? daysBetween(today, c.pilot_end) : null;
                return {
                  id: c.id,
                  cells: [
                    c.name,
                    day ? `${day} / 30` : c.paid_since ? "Setting up" : "—",
                    <span key="e" className={left !== null && left <= 5 ? "text-negative" : ""}>{fmtDay(c.pilot_end)}{left !== null && left >= 0 && left <= 5 ? ` · ${left}d left` : ""}</span>,
                    c.baseline_missed ?? "—",
                    money(c.job_value),
                    `${setupDone(c)} / ${SETUP_STEPS.length}`,
                    <span key="r" className="line-clamp-2">{c.result || "—"}</span>,
                  ],
                };
              })}
            />
          ) : (
            <EmptyState title="Nobody in their first month.">When a first payment arrives, open the company&rsquo;s page and press &ldquo;Open their setup&rdquo;.</EmptyState>
          )}
        </Panel>

        <Panel title="After the first month" aside={paying.length ? `${money(paying.reduce((n, c) => n + (c.price ?? 0), 0))} / month` : undefined}>
          {paying.length ? (
            <Table
              head={["Company", "Price / month", "First payment", "Months", "Result"]}
              rows={paying.map((c) => ({
                id: c.id,
                cells: [
                  c.name,
                  money(c.price),
                  fmtDay(c.paid_since, true),
                  c.paid_since ? Math.max(1, Math.ceil(daysBetween(c.paid_since, today) / 30)) : "—",
                  <span key="r" className="line-clamp-2">{c.result || "—"}</span>,
                ],
              }))}
            />
          ) : (
            <EmptyState title="No paying customers yet.">Your first one is the hardest. Move a company to Paying and set their price.</EmptyState>
          )}
        </Panel>
      </div>
    </>
  );
}

function Table({ head, rows }: { head: string[]; rows: Array<{ id: string; cells: React.ReactNode[] }> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-[14px]">
        <thead>
          <tr className="border-b border-line bg-paper/60 text-[12px] text-faint">
            {head.map((h) => <th key={h} className="px-5 py-2.5" style={{ fontWeight: 400 }}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line first:border-t-0 hover:bg-[#faf8f3]">
              {r.cells.map((cell, i) => (
                <td key={i} className={`px-5 py-3 align-top ${i ? "text-muted" : ""}`}>
                  {i === 0 ? <Link href={`/crm/companies/${r.id}`} className="text-ink hover:underline" style={{ fontWeight: 500 }}>{cell}</Link> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
