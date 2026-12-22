import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { activitiesSince, getSettings, listCompanies, recentActivities } from "@/lib/sales/data";
import { STAGES, STAGE_LABEL, addDays, dueState, localDate } from "@/lib/sales/model";
import { EmptyState, Meter, PageHeader, StatTiles, money } from "@/components/ui";
import { ActivityItem, CompanyLine, Panel } from "./_components/bits";

export const dynamic = "force-dynamic";

const BAR: Record<string, string> = {
  prospect: "#d9d4c8", emailed: "#a9bde8", followed_up: "#7f9ee6", replied: "#ed9b54", call_booked: "#9b85dc", pilot: "#4cc48c", paying: "#19c46a", lost: "#e9a3aa",
};

export default async function CrmDashboard() {
  await requireOperator();
  const s = await getSettings();
  const now = new Date();
  const today = localDate(now, s.timezone);
  const [companies, recent, acts] = await Promise.all([listCompanies(), recentActivities(10), activitiesSince(new Date(now.getTime() - 8 * 864e5).toISOString())]);
  const byId = new Map(companies.map((c) => [c.id, c]));

  const emailed = companies.filter((c) => c.stage !== "prospect");
  const replied = companies.filter((c) => ["replied", "call_booked", "pilot", "paying"].includes(c.stage));
  const pilots = companies.filter((c) => c.stage === "pilot");
  const paying = companies.filter((c) => c.stage === "paying");
  const mrr = paying.reduce((a, c) => a + (c.price ?? 0), 0);
  const weekAgo = addDays(today, -6);
  const day = (iso: string) => localDate(new Date(iso), s.timezone);
  const sentToday = acts.filter((a) => (a.type === "email" || a.type === "followup") && day(a.at) === today).length;
  const firstThisWeek = acts.filter((a) => a.type === "email" && day(a.at) >= weekAgo).length;
  const due = companies.filter((c) => ["late", "today"].includes(dueState(c, today) ?? "")).sort((a, b) => (a.next_date ?? "").localeCompare(b.next_date ?? ""));
  const counts = STAGES.map((st) => ({ st, n: companies.filter((c) => c.stage === st).length }));
  const max = Math.max(1, ...counts.map((x) => x.n));

  const finding = companies.length
    ? `${companies.length} compan${companies.length === 1 ? "y" : "ies"} tracked. ${due.length ? `${due.length} follow-up${due.length === 1 ? "" : "s"} due.` : "Nothing due right now."}`
    : "Add the first HVAC companies you want to reach, then work the Today list every morning.";

  return (
    <>
      <PageHeader
        title="Dashboard"
        finding={finding}
        actions={
          <>
            <Link href="/crm/find" className="btn-secondary">Find companies</Link>
            <Link href="/crm/companies/new" className="btn-primary">Add a company</Link>
          </>
        }
      />

      <StatTiles
        items={[
          { label: "Emailed", value: emailed.length, hint: `${firstThisWeek} first emails in 7 days`, tone: "new" },
          { label: "Reply rate", value: `${emailed.length ? Math.round((replied.length / emailed.length) * 100) : 0}%`, hint: `${replied.length} replied`, tone: "wait" },
          { label: "In their first month", value: pilots.length, hint: `${companies.filter((c) => c.stage === "call_booked").length} calls booked`, tone: "repeat" },
          { label: "Monthly revenue", value: money(mrr), hint: `${paying.length} paying customer${paying.length === 1 ? "" : "s"}`, tone: "money" },
        ]}
      />

      <div className="panel mt-3.5 flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-4">
        <span className="text-[15px] text-ink" style={{ fontWeight: 500 }}>Today&apos;s outreach</span>
        <span className="num text-[14px] text-muted">{sentToday} / {s.daily_goal} emails</span>
        <div className="min-w-[160px] flex-1"><Meter pct={(sentToday / s.daily_goal) * 100} tone={sentToday >= s.daily_goal ? "green" : "wait"} /></div>
        {sentToday >= s.daily_goal ? <span className="text-[13px] text-positive" style={{ fontWeight: 500 }}>Goal reached</span> : null}
      </div>

      <div className="mt-3.5 grid gap-3.5 lg:grid-cols-[1.35fr_1fr]">
        <Panel title="Follow-ups due" aside={<Link href="/crm/today" className="link">See all</Link>}>
          {due.length ? (
            <ul>{due.slice(0, 8).map((c) => <CompanyLine key={c.id} c={c} today={today} />)}</ul>
          ) : (
            <div className="p-5"><EmptyState title="Nothing due.">Send first emails and ENQOR sets the follow-up dates for you.</EmptyState></div>
          )}
        </Panel>
        <Panel title="Pipeline" aside={<Link href="/crm/pipeline" className="link">Open board</Link>}>
          <ul className="px-5 py-3">
            {counts.map(({ st, n }) => (
              <li key={st} className="grid grid-cols-[110px_1fr_32px] items-center gap-3 py-1.5 text-[14px]">
                <span className="text-muted">{STAGE_LABEL[st]}</span>
                <span className="h-5 overflow-hidden rounded-md bg-paper">
                  <span className="block h-full rounded-md" style={{ width: `${(n / max) * 100}%`, background: BAR[st] }} />
                </span>
                <span className="num text-right text-ink" style={{ fontWeight: 500 }}>{n}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Recent activity" className="mt-3.5">
        {recent.length ? (
          <ul className="px-5 py-2">{recent.map((a) => <ActivityItem key={a.id} a={a} tz={s.timezone} company={byId.get(a.company_id)} />)}</ul>
        ) : (
          <div className="p-5"><EmptyState title="No activity yet." /></div>
        )}
      </Panel>
    </>
  );
}
