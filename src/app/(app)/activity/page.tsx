import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { EmptyState, PageHeader, UnderlineTabs, fmtDateTime, timeAgo } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { resolveAlert, retryJob, runQueueNow } from "../actions";
import { JobStatus, LeadLink, jobKind, jobNote, jobTitle, type JobRow } from "./_components/jobs";

export const metadata: Metadata = { title: "Activity" };

const TABS = ["alerts", "failed", "scheduled", "done"] as const;
type Tab = (typeof TABS)[number];
const DONE_DAYS = 7;

type AlertRow = {
  id: number;
  severity: string;
  kind: string;
  message: string;
  lead_id: string | null;
  created_at: string;
  leads: { name: string | null; phone: string | null } | null;
};

const JOB_COLS = "id, kind, payload, status, result, last_error, attempts, max_attempts, run_at, updated_at, lead_id, leads(name, phone)";

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { org } = await requireMember();
  const tz = org.timezone || "UTC";
  const db = adminDb();
  const doneSince = new Date(Date.now() - DONE_DAYS * 86_400_000).toISOString();

  const [alertsRes, failedRes, scheduledRes, doneRes] = await Promise.all([
    db
      .from("alerts")
      .select("id, severity, kind, message, lead_id, created_at, leads(name, phone)", { count: "exact" })
      .eq("org_id", org.id)
      .is("resolved_at", null)
      .order("created_at", { ascending: false })
      .limit(100),
    db.from("jobs").select(JOB_COLS, { count: "exact" }).eq("org_id", org.id).eq("status", "failed").order("updated_at", { ascending: false }).limit(100),
    db.from("jobs").select(JOB_COLS, { count: "exact" }).eq("org_id", org.id).in("status", ["pending", "running"]).order("run_at").limit(150),
    db
      .from("jobs")
      .select(JOB_COLS, { count: "exact" })
      .eq("org_id", org.id)
      .in("status", ["done", "skipped", "cancelled", "failed"])
      .gte("updated_at", doneSince)
      .order("updated_at", { ascending: false })
      .limit(150),
  ]);
  const alerts = (alertsRes.data ?? []) as unknown as AlertRow[];
  const failed = (failedRes.data ?? []) as unknown as JobRow[];
  const scheduled = (scheduledRes.data ?? []) as unknown as JobRow[];
  const done = (doneRes.data ?? []) as unknown as JobRow[];
  const count = {
    alerts: alertsRes.count ?? alerts.length,
    failed: failedRes.count ?? failed.length,
    scheduled: scheduledRes.count ?? scheduled.length,
    done: doneRes.count ?? done.length,
  };
  const held = scheduled.filter((j) => j.status === "pending" && j.result?.startsWith("held")).length;

  const asked = (await searchParams).tab;
  const tab: Tab = TABS.includes(asked as Tab) ? (asked as Tab) : count.alerts ? "alerts" : "scheduled";

  const part = (n: number, one: string, many: string) => (
    <>
      <span className={`num ${n ? "text-ink" : ""}`}>{n}</span> {n === 1 ? one : many}
    </>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity"
        finding={
          <>
            {part(count.alerts, "open alert", "open alerts")}
            {" · "}
            {count.failed ? <span className="text-negative">{part(count.failed, "failed automation", "failed automations")}</span> : part(0, "", "failed automations")}
            {" · "}
            {part(count.scheduled, "scheduled", "scheduled")}
            {held ? (
              <>
                , <span className="num text-warning">{held}</span> held
              </>
            ) : null}
          </>
        }
        actions={
          <form action={runQueueNow}>
            <SubmitButton className="btn-secondary" pending="Running…">
              Run due automations now
            </SubmitButton>
          </form>
        }
      />

      <UnderlineTabs
        label="Activity"
        items={[
          { href: "/activity?tab=alerts", label: "Alerts", count: count.alerts, active: tab === "alerts" },
          { href: "/activity?tab=failed", label: "Failed", count: count.failed, active: tab === "failed" },
          { href: "/activity?tab=scheduled", label: "Scheduled", count: count.scheduled, active: tab === "scheduled" },
          { href: "/activity?tab=done", label: "Done", count: count.done, active: tab === "done" },
        ]}
      />

      {tab === "alerts" ? <AlertsList alerts={alerts} tz={tz} /> : null}
      {tab === "failed" ? <FailedList jobs={failed} tz={tz} /> : null}
      {tab === "scheduled" ? (
        scheduled.length ? (
          <Timeline jobs={scheduled} tz={tz} at="run_at" />
        ) : (
          <EmptyState title="Nothing scheduled.">Replies, follow-ups and response-time checks appear here as soon as a new enquiry comes in.</EmptyState>
        )
      ) : null}
      {tab === "done" ? (
        done.length ? (
          <>
            <p className="text-[13px] text-faint">Everything that ran, was skipped or was cancelled in the last {DONE_DAYS} days, newest first.</p>
            <Timeline jobs={done} tz={tz} at="updated_at" />
          </>
        ) : (
          <EmptyState title={`Nothing has run in the last ${DONE_DAYS} days.`}>Sent messages and staff notices are listed here once they go out.</EmptyState>
        )
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------ */

const SEVERITY: Record<string, { dot: string; label: string }> = {
  error: { dot: "bg-negative", label: "Error" },
  warning: { dot: "bg-wait", label: "Warning" },
  info: { dot: "bg-faint", label: "Info" },
};

function AlertsList({ alerts, tz }: { alerts: AlertRow[]; tz: string }) {
  if (!alerts.length) {
    return <EmptyState title="All clear.">Failed messages and missed response targets show up here when a person needs to step in.</EmptyState>;
  }
  return (
    <ul className="panel divide-y divide-rule" aria-label="Open alerts">
      {alerts.map((a) => {
        const sev = SEVERITY[a.severity] ?? SEVERITY.info;
        return (
          <li key={a.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 px-4 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:px-5">
            <span className={`mt-2 h-2 w-2 rounded-full sm:mt-0 ${sev.dot}`} role="img" aria-label={sev.label} />
            <div className="min-w-0">
              <p className="text-[15px] text-ink">{a.message}</p>
              <p className="mt-1 text-[13px] text-faint">
                <time dateTime={a.created_at} className="num" title={fmtDateTime(a.created_at, tz)}>
                  {fmtDateTime(a.created_at, tz)}
                </time>
                <span className="num"> · {timeAgo(a.created_at)} ago</span>
                {a.lead_id ? (
                  <>
                    {" · "}
                    <LeadLink id={a.lead_id} lead={a.leads} />
                  </>
                ) : null}
              </p>
            </div>
            <form action={resolveAlert.bind(null, a.id)} className="col-start-2 mt-3 sm:col-start-auto sm:mt-0">
              <SubmitButton className="btn-secondary btn-sm" pending="Resolving…">
                Resolve
              </SubmitButton>
            </form>
          </li>
        );
      })}
    </ul>
  );
}

function FailedList({ jobs, tz }: { jobs: JobRow[]; tz: string }) {
  if (!jobs.length) {
    return <EmptyState title="No failed automations.">If a text or email can&apos;t be sent after every retry, it lands here so you can try again.</EmptyState>;
  }
  return (
    <ul className="panel divide-y divide-rule" aria-label="Failed automations">
      {jobs.map((j) => (
        <li key={j.id} className="grid gap-x-4 gap-y-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="text-[15px] text-ink" style={{ fontWeight: 500 }}>
                {jobTitle(j)}
              </span>
              <span className="text-[13px] text-faint">{jobKind(j.kind)}</span>
            </div>
            <p className="mt-1.5 line-clamp-2 border-l-2 border-negative/50 pl-2.5 text-[13px] leading-5 break-words text-negative">
              {j.last_error || "Failed without an error message."}
            </p>
            <p className="mt-1.5 text-[13px] text-faint">
              <LeadLink id={j.lead_id} lead={j.leads} />
              <span className="num">
                {" · "}
                {j.attempts} of {j.max_attempts} attempts
              </span>
              {" · failed "}
              <time dateTime={j.updated_at} className="num">
                {fmtDateTime(j.updated_at, tz)}
              </time>
            </p>
          </div>
          <form action={retryJob.bind(null, j.id)}>
            <SubmitButton className="btn-secondary btn-sm" pending="Retrying…">
              Retry
            </SubmitButton>
          </form>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------------------------ */

function dayKey(iso: string, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

function dayLabel(key: string, tz: string) {
  const now = Date.now();
  if (key === dayKey(new Date(now).toISOString(), tz)) return "Today";
  if (key === dayKey(new Date(now + 86_400_000).toISOString(), tz)) return "Tomorrow";
  if (key === dayKey(new Date(now - 86_400_000).toISOString(), tz)) return "Yesterday";
  const [y, m, d] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(Date.UTC(y, m - 1, d)));
}

function clock(iso: string, tz: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/** Jobs grouped by day: mono time column, what happens, who it's for, status. */
function Timeline({ jobs, tz, at }: { jobs: JobRow[]; tz: string; at: "run_at" | "updated_at" }) {
  const groups: Array<{ key: string; jobs: JobRow[] }> = [];
  for (const j of jobs) {
    const key = dayKey(j[at], tz);
    const g = groups[groups.length - 1];
    if (g && g.key === key) g.jobs.push(j);
    else groups.push({ key, jobs: [j] });
  }
  const now = Date.now();

  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.key} className="panel" aria-label={dayLabel(g.key, tz)}>
          <div className="flex items-baseline justify-between border-b border-line px-4 py-3 sm:px-5">
            <h2 className="h2">{dayLabel(g.key, tz)}</h2>
            <span className="num text-[13px] text-faint">{g.jobs.length}</span>
          </div>
          <ol className="divide-y divide-rule">
            {g.jobs.map((j) => {
              const note = jobNote(j);
              const overdue = at === "run_at" && j.status === "pending" && +new Date(j.run_at) < now;
              return (
                <li
                  key={j.id}
                  className="grid grid-cols-[4.25rem_minmax(0,1fr)] gap-x-3 px-4 py-3 hover:bg-paper sm:grid-cols-[5.5rem_minmax(0,1fr)_8rem_6.5rem] sm:items-center sm:px-5"
                >
                  <time dateTime={j[at]} className="num pt-px text-[13px] text-muted sm:pt-0" title={fmtDateTime(j[at], tz)}>
                    {clock(j[at], tz)}
                  </time>
                  <div className="min-w-0">
                    <div className="text-[15px] text-ink">{jobTitle(j)}</div>
                    <p className="mt-0.5 truncate text-[13px] text-faint">
                      <LeadLink id={j.lead_id} lead={j.leads} />
                      {overdue ? <span className="text-warning"> · due now</span> : null}
                      {note ? (
                        <span className={note.tone === "bad" ? "text-negative" : note.tone === "wait" ? "text-warning" : ""}> · {note.text}</span>
                      ) : null}
                    </p>
                    <div className="mt-2 flex items-center gap-2 sm:hidden">
                      <JobStatus j={j} />
                      <span className="text-[13px] text-faint">{jobKind(j.kind)}</span>
                    </div>
                  </div>
                  <span className="hidden text-[13px] text-faint sm:block">{jobKind(j.kind)}</span>
                  <span className="hidden justify-self-end sm:block">
                    <JobStatus j={j} />
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
