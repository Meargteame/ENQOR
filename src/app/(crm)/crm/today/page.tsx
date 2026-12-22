import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { getSettings, listCompanies } from "@/lib/sales/data";
import { addDays, dueState, localDate } from "@/lib/sales/model";
import { EmptyState, PageHeader } from "@/components/ui";
import { CompanyLine, Panel, fmtDay } from "../_components/bits";

export const dynamic = "force-dynamic";

export default async function CrmToday() {
  await requireOperator();
  const s = await getSettings();
  const today = localDate(new Date(), s.timezone);
  const companies = await listCompanies();
  const byDate = (a: { next_date: string | null }, b: { next_date: string | null }) => (a.next_date ?? "").localeCompare(b.next_date ?? "");
  const late = companies.filter((c) => dueState(c, today) === "late").sort(byDate);
  const now = companies.filter((c) => dueState(c, today) === "today");
  const ending = companies.filter((c) => c.stage === "pilot" && c.pilot_end && c.pilot_end <= addDays(today, 5)).sort((a, b) => (a.pilot_end ?? "").localeCompare(b.pilot_end ?? ""));
  const fresh = companies.filter((c) => c.stage === "prospect" && !!c.email).sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(0, s.daily_goal);

  const block = (title: string, rows: typeof companies, empty: string, extra?: (c: (typeof companies)[number]) => React.ReactNode) => (
    <Panel title={title} aside={`${rows.length}`} className="mb-3.5">
      {rows.length ? <ul>{rows.map((c) => <CompanyLine key={c.id} c={c} today={today} extra={extra?.(c)} />)}</ul> : <div className="p-5"><EmptyState title={empty} /></div>}
    </Panel>
  );

  return (
    <>
      <PageHeader
        title="Today"
        finding={`${new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${today}T12:00:00Z`))}. ${late.length + now.length ? `${late.length + now.length} to follow up${late.length ? `, ${late.length} overdue` : ""}.` : "No follow-ups due."}`}
        actions={<Link href="/crm/find" className="btn-secondary">Find more companies</Link>}
      />
      {block("Overdue", late, "Nothing overdue.")}
      {block("Due today", now, "Nothing due today.")}
      {block("First months ending within 5 days", ending, "Nobody's first month ends soon. When one does, send their results and check the refund promise.", (c) => (
        <span className="hidden text-[13px] text-muted md:inline">ends {fmtDay(c.pilot_end)}</span>
      ))}
      {block(`Next ${s.daily_goal} to email`, fresh, "Nobody with an email left in To contact. Add more from Find companies.")}
    </>
  );
}
