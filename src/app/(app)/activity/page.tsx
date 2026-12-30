import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { canSeeLead } from "@/lib/permissions";
import { adminDb } from "@/lib/supabase/admin";
import Link from "next/link";
import { EmptyState, PageHeader, fmtDateTime, timeAgo } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { resolveAlert, retryJob, runQueueNow } from "../actions";
import { JobStatus, LeadLink, jobDot, jobKind, jobNote, jobTitle, type JobRow } from "./_components/jobs";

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
  leads: { name: string | null; phone: string | null; assigned_to?: string | null } | null;
};

// jobs and alerts each have two foreign keys to leads (lead_id, and the same-business one), so the lookup must name one.
const JOB_COLS = "id, kind, payload, status, result, last_error, attempts, max_attempts, run_at, updated_at, lead_id, leads!jobs_lead_id_fkey(name, phone, assigned_to)";

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { org, user, perms } = await requireMember();
  const tz = org.timezone || "UTC";
  const db = adminDb();
  const doneSince = new Date(Date.now() - DONE_DAYS * 86_400_000).toISOString();

  const [alertsRes, failedRes, scheduledRes, doneRes] = await Promise.all([
    db
      .from("alerts")
      .select("id, severity, kind, message, lead_id, created_at, leads!alerts_lead_id_fkey(name, phone, assigned_to)", { count: "exact" })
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
  // A failed lookup must never read as "all clear".
  const failure = alertsRes.error ?? failedRes.error ?? scheduledRes.error ?? doneRes.error;
  if (failure) throw new Error(`Activity couldn't load: ${failure.message}`);
  // Staff limited to their own leads only see activity on those (and business-wide items with no lead).
  const mine = <T extends { lead_id: string | null; leads: { assigned_to?: string | null } | null }>(rows: T[]) =>
    perms.allLeads ? rows : rows.filter((r) => !r.lead_id || canSeeLead(perms, user.id, { assigned_to: r.leads?.assigned_to ?? null }));
  const alerts = mine((alertsRes.data ?? []) as unknown as AlertRow[]);
  const failed = mine((failedRes.data ?? []) as unknown as JobRow[]);
  const scheduled = mine((scheduledRes.data ?? []) as unknown as JobRow[]);
  const done = mine((doneRes.data ?? []) as unknown as JobRow[]);
  const total = (c: number | null, rows: unknown[]) => (perms.allLeads ? (c ?? rows.length) : rows.length);
  const count = {
    alerts: total(alertsRes.count, alerts),
    failed: total(failedRes.count, failed),
    scheduled: total(scheduledRes.count, scheduled),
    done: total(doneRes.count, done),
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

      <TileTabs
        tab={tab}
        items={[
          { key: "alerts", label: "Open alerts", value: count.alerts, hint: count.alerts ? "Need a person" : "All clear", tone: count.alerts ? "late" : "calm", icon: ICONS.alert },
          { key: "failed", label: "Failed", value: count.failed, hint: count.failed ? "Retry or check the lead" : "Nothing failed", tone: count.failed ? "late" : "calm", icon: ICONS.failed },
          { key: "scheduled", label: "Scheduled", value: count.scheduled, hint: held ? `${held} held for quiet hours` : "Going out on time", tone: held ? "wait" : "new", icon: ICONS.clock },
          { key: "done", label: `Done, ${DONE_DAYS} days`, value: count.done, hint: "Sent, checked or skipped", tone: "money", icon: ICONS.done },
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

const SEVERITY: Record<string, { tile: string; label: string }> = {
  error: { tile: "bg-negative-bg text-negative", label: "Error" },
  warning: { tile: "bg-warning-bg text-warning", label: "Warning" },
  info: { tile: "bg-dusk text-muted", label: "Info" },
};
const kindLabel = (k: string) =>
  k
    .replace(/[_.]/g, " ")
    .replace(/\b(sla|sms)\b/gi, (w) => w.toUpperCase())
    .replace(/^\w/, (c) => c.toUpperCase());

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
            <span className={`grid h-8 w-8 place-items-center rounded-[9px] ${sev.tile}`} role="img" aria-label={sev.label}>{ICONS.alert}</span>
            <div className="min-w-0">
              <p className="text-[15px] text-ink">{a.message}</p>
              <p className="mt-1 text-[13px] text-faint">
                <span className="text-muted">{kindLabel(a.kind)}</span>
                {" · "}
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

/** Jobs grouped by day as a trail: time, a dot whose colour is the state, what happens and for whom. */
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
        <section key={g.key} className="panel overflow-hidden" aria-label={dayLabel(g.key, tz)}>
          <div className="flex items-baseline justify-between border-b border-line px-4 py-3 sm:px-5">
            <h2 className="h2">{dayLabel(g.key, tz)}</h2>
            <span className="num text-[13px] text-faint">{g.jobs.length}</span>
          </div>
          <ol className="relative py-1">
            <span className="absolute top-0 bottom-0 left-[calc(1rem+4.25rem+0.75rem+4px)] w-px bg-line sm:left-[calc(1.25rem+5rem+0.75rem+4px)]" aria-hidden />
            {g.jobs.map((j) => {
              const note = jobNote(j);
              const overdue = at === "run_at" && j.status === "pending" && +new Date(j.run_at) < now;
              return (
                <li
                  key={j.id}
                  className="relative grid grid-cols-[4.25rem_10px_minmax(0,1fr)] gap-x-3 px-4 py-3 transition-colors hover:bg-[#faf8f3] sm:grid-cols-[5rem_10px_minmax(0,1fr)_8rem_6.5rem] sm:items-center sm:px-5"
                >
                  <time dateTime={j[at]} className="num pt-px text-[13px] text-muted sm:pt-0" title={fmtDateTime(j[at], tz)}>
                    {clock(j[at], tz)}
                  </time>
                  <span className={`relative mt-[7px] h-2.5 w-2.5 rounded-full ring-4 ring-white sm:mt-0 ${jobDot(j, now)}`} aria-hidden />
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

/* ------------------------------------------------------------------------------------ */

const I = (d: React.ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);
const ICONS = {
  alert: I(<><path d="M8 2.2 14.3 13H1.7L8 2.2Z" /><path d="M8 6.5v3M8 11.3v.2" /></>),
  failed: I(<><circle cx="8" cy="8" r="6" /><path d="m5.8 5.8 4.4 4.4M10.2 5.8l-4.4 4.4" /></>),
  clock: I(<><circle cx="8" cy="8" r="6" /><path d="M8 4.8V8l2.2 1.4" /></>),
  done: I(<><circle cx="8" cy="8" r="6" /><path d="m5.4 8.2 1.8 1.8 3.4-3.6" /></>),
};

type TileItem = { key: Tab; label: string; value: number; hint: string; tone: "late" | "calm" | "wait" | "new" | "money"; icon: React.ReactNode };

/** The four numbers that matter, as tinted tiles that are also the tabs. Tint = state (red needs you, orange held, blue upcoming, green done). */
function TileTabs({ items, tab }: { items: TileItem[]; tab: Tab }) {
  return (
    <nav aria-label="Activity" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-3.5">
      {items.map((t) => {
        const active = t.key === tab;
        return (
          <Link
            key={t.key}
            href={`/activity?tab=${t.key}`}
            aria-current={active ? "page" : undefined}
            className={`tile tile-${t.tone} min-h-[118px] transition-shadow ${active ? "shadow-[0_0_0_2px_var(--color-ink)]" : "hover:shadow-[0_0_0_1px_rgb(37_37_37/0.25)]"}`}
          >
            <span aria-hidden="true" className="halftone-corner" />
            <span className="relative flex items-center gap-2 text-[13px] text-ink">
              <span className="opacity-70">{t.icon}</span>
              {t.label}
            </span>
            <span className="num relative mt-auto pt-4 text-[30px] leading-none tracking-[-0.02em] text-ink lg:text-[36px]" style={{ fontWeight: 500 }}>
              {t.value}
            </span>
            <span className="relative mt-2 text-[13px] text-muted">{t.hint}</span>
          </Link>
        );
      })}
    </nav>
  );
}
