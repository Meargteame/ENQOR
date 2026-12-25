import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { nextGoal, planDay, startingGoal, inEmailFlow } from "@/lib/sales/daily";
import { emailsSentToday, firstEmailAt, getSettings, listCompanies } from "@/lib/sales/data";
import { MAX_GOAL, addDays, daysBetween, dueState, localDate } from "@/lib/sales/model";
import { Meter, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { CompanyLine, Panel, fmtDay } from "../_components/bits";
import { closeQuietAction, startEmailsAction } from "../send-email";

export const dynamic = "force-dynamic";

export default async function CrmToday() {
  await requireOperator();
  const s = await getSettings();
  const today = localDate(new Date(), s.timezone);
  const [everyone, sent, first] = await Promise.all([listCompanies(), emailsSentToday(s.timezone), firstEmailAt()]);
  const plan = planDay(everyone, today);
  const waiting = everyone.filter((c) => c.stage === "replied" && ["late", "today"].includes(dueState(c, today) ?? "")).length;
  const goal = startingGoal(s.daily_goal);
  const left = Math.max(0, goal - sent);
  const raise = first ? nextGoal(goal, daysBetween(localDate(new Date(first), s.timezone), today)) : null;
  // Whoever only got emails so far is looked after under Emails. These lists are the people who need more than that.
  const companies = everyone.filter((c) => !inEmailFlow(c));
  const byDate = (a: { next_date: string | null }, b: { next_date: string | null }) => (a.next_date ?? "").localeCompare(b.next_date ?? "");
  const late = companies.filter((c) => dueState(c, today) === "late").sort(byDate);
  const now = companies.filter((c) => dueState(c, today) === "today");
  const ending = companies.filter((c) => c.stage === "pilot" && c.pilot_end && c.pilot_end <= addDays(today, 5)).sort((a, b) => (a.pilot_end ?? "").localeCompare(b.pilot_end ?? ""));

  const block = (title: string, rows: typeof companies, extra?: (c: (typeof companies)[number]) => React.ReactNode) => rows.length ? (
    <Panel title={title} aside={`${rows.length}`} className="mb-3.5">
      <ul>{rows.map((c) => <CompanyLine key={c.id} c={c} today={today} extra={extra?.(c)} />)}</ul>
    </Panel>
  ) : null;

  return (
    <>
      <PageHeader
        title="Today"
        finding={`${new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${today}T12:00:00Z`))}. ${late.length + now.length ? `${late.length + now.length} to get back to${late.length ? `, ${late.length} overdue` : ""}.` : "Nobody is waiting for you."}`}
        actions={<Link href="/crm/find" className="btn-secondary">Find more companies</Link>}
      />
      <Panel title="Emails" aside={`${sent} of ${goal} sent today`} className="mb-3.5">
        <div className="grid gap-4 px-5 py-4">
          <Meter pct={(sent / goal) * 100} tone={left ? "wait" : "green"} />
          <form action={startEmailsAction} className="flex flex-wrap items-center gap-3">
            <p className="min-w-[220px] flex-1 text-[14px] text-muted">
              {left
                ? `ENQOR picks the companies and writes each email. You read it and press Enter.${plan.followUps.length ? ` ${Math.min(left, plan.followUps.length)} follow-up${Math.min(left, plan.followUps.length) === 1 ? " comes" : "s come"} first.` : ""}`
                : "That's all for today. Tomorrow's emails will be here in the morning."}
            </p>
            <label className="flex items-center gap-2 text-[14px] text-muted">
              <input name="daily_goal" type="number" min={1} max={MAX_GOAL} required defaultValue={goal} className="input !w-[76px]" />
              a day
            </label>
            <SubmitButton pending="Opening…">{!left ? "Save" : sent ? "Go on" : "Start"}</SubmitButton>
          </form>
          {raise ? <p className="text-[13px] text-muted">If few emails bounced and nobody complained, you can go up to {raise} a day. Otherwise stay at {goal}.</p> : null}
          {plan.quiet.length ? (
            <form action={closeQuietAction} className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
              <span className="flex-1 text-[14px] text-muted">{plan.quiet.length} got both emails a week ago or more and never answered.</span>
              <SubmitButton pending="Moving…" className="btn-secondary btn-sm">Move to Lost</SubmitButton>
            </form>
          ) : null}
          {first ? (
            <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
              <span className="flex-1 text-[14px] text-muted">{waiting ? <span className="text-ink" style={{ fontWeight: 500 }}>{waiting} waiting for you to write back.</span> : "See who wrote back."}</span>
              <Link href="/crm/today/answers" className={`${waiting ? "btn-primary" : "btn-secondary"} btn-sm`}>Answers</Link>
            </div>
          ) : null}
        </div>
      </Panel>
      {block("Overdue", late)}
      {block("Due today", now)}
      {block("First months ending within 5 days", ending, (c) => (
        <span className="hidden text-[13px] text-muted md:inline">ends {fmtDay(c.pilot_end)}</span>
      ))}
    </>
  );
}
