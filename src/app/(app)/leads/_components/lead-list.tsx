import Link from "next/link";
import { Badge, StatusBadge, fmtDateTime, fmtDuration, fmtPhone } from "@/components/ui";
import { SERVICE_LABEL, SOURCE_LABEL, TASK_LABEL, type Lead, type TaskKind } from "@/lib/types";
import { fmtDue } from "../../tasks/_components/task-bits";
import { dayLabel, windowLabel } from "../../schedule/_components/appt-bits";
import { AssigneeAvatar, LeadAvatar, ServiceIcon, SourceIcon, ageMs, isWaiting, leadName, targetMs, type People } from "./shared";

const COLS =
  "md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_7.5rem_8.5rem_10rem] md:items-center md:gap-x-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_7.5rem_8.5rem_10rem]";

type NextTask = { kind: TaskKind; due_at: string };
type NextVisit = { starts_at: string; ends_at: string };

function Response({ l, now, slaMinutes, next, visit, tz }: { l: Lead; now: number; slaMinutes: number; next?: NextTask; visit?: NextVisit; tz: string }) {
  if (!isWaiting(l) && visit) {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#0f6e66]" style={{ fontWeight: 500 }} title="Next visit booked">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14Z" />
          <circle cx="8" cy="6.5" r="1.6" />
        </svg>
        {dayLabel(visit.starts_at, new Date(now), tz)} {windowLabel(visit.starts_at, visit.ends_at, tz)}
      </span>
    );
  }
  if (!isWaiting(l) && next) {
    const overdue = new Date(next.due_at).getTime() < now;
    return (
      <span
        className={`inline-flex items-center gap-1.5 whitespace-nowrap ${overdue ? "text-negative" : "text-muted"}`}
        style={overdue ? { fontWeight: 500 } : undefined}
        title={`Next follow-up: ${TASK_LABEL[next.kind]}, ${fmtDue(next.due_at, new Date(now), tz)}`}
      >
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
          <rect x="2.5" y="3" width="11" height="10.5" rx="2" />
          <path d="M2.5 6.5h11M5.5 1.5v3M10.5 1.5v3" />
        </svg>
        {overdue ? "Overdue" : fmtDue(next.due_at, new Date(now), tz)}
      </span>
    );
  }
  if (!isWaiting(l)) {
    return <span className="text-faint">{l.handed_off_at ? "With staff" : "Contacted"}</span>;
  }
  const waited = ageMs(l.created_at, now);
  const late = waited > targetMs(l, slaMinutes);
  return (
    <span className={`inline-flex items-center gap-1.5 ${late ? "text-negative" : "text-warning"}`} style={{ fontWeight: 500 }}>
      <span aria-hidden="true" className={`inline-block h-1.5 w-1.5 rounded-full ${late ? "bg-negative" : "bg-wait"}`} />
      Waiting {fmtDuration(waited)}
    </span>
  );
}

/** Lead rows: a ruled table on desktop, a stacked list on phones. Each row links to the lead. */
export function LeadList({
  leads,
  now,
  tz,
  slaMinutes,
  people,
  nextTask = {},
  nextVisit = {},
  recovery = {},
}: {
  leads: Lead[];
  now: number;
  tz: string;
  slaMinutes: number;
  people: People;
  nextTask?: Record<string, NextTask>;
  nextVisit?: Record<string, NextVisit>;
  /** Leads with missed calls: reached since ("recovered") or not yet. */
  recovery?: Record<string, "recovered" | "missed">;
}) {
  return (
    <div className="overflow-hidden rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
      <div className={`hidden border-b border-line px-5 pt-3.5 pb-2.5 text-[13px] text-faint ${COLS}`} role="presentation">
        <span>Lead</span>
        <span>Job</span>
        <span className="hidden lg:block">Source</span>
        <span>Status</span>
        <span className="text-right">Received</span>
        <span className="text-right">Response</span>
      </div>
      <ul className="divide-y divide-rule">
        {leads.map((l) => (
          <li key={l.id}>
            <Link href={`/leads/${l.id}`} className={`group block px-5 py-3 transition-colors hover:bg-paper ${COLS}`}>
              {/* Lead */}
              <div className="flex min-w-0 items-center justify-between gap-3 md:flex">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <LeadAvatar lead={l} />
                  <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-ink group-hover:underline" style={{ fontWeight: 500 }}>
                      {leadName(l)}
                    </span>
                    {l.urgency === "emergency" ? <Badge tone="negative" className="h-5 px-2 text-[11px]">Urgent</Badge> : null}
                    {recovery[l.id] === "recovered" ? <Badge tone="positive" className="h-5 px-2 text-[11px]">Recovered</Badge> : null}
                    {l.assigned_to ? <AssigneeAvatar person={people[l.assigned_to]} size={20} /> : null}
                  </div>
                  <div className="num truncate text-[13px] text-faint">
                    {[fmtPhone(l.phone), l.email].filter(Boolean).join(" · ") || "No contact details"}
                  </div>
                  </div>
                </div>
                <span className="md:hidden">
                  <StatusBadge status={l.status} />
                </span>
              </div>

              {/* Phone-only meta line */}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-12 text-[13px] text-muted md:hidden">
                <span className="flex items-center gap-1.5">
                  <ServiceIcon type={l.service_type} className="text-faint" />
                  {SERVICE_LABEL[l.service_type]}
                </span>
                <span className="num text-faint">{fmtDateTime(l.created_at, tz)}</span>
                {isWaiting(l) ? (
                  <span className="num">
                    <Response l={l} now={now} slaMinutes={slaMinutes} next={nextTask[l.id]} visit={nextVisit[l.id]} tz={tz} />
                  </span>
                ) : null}
              </div>

              {/* Desktop cells */}
              <span className="hidden min-w-0 items-center gap-1.5 text-muted md:flex">
                <ServiceIcon type={l.service_type} className="text-faint" />
                <span className="truncate">{SERVICE_LABEL[l.service_type]}</span>
              </span>
              <span className="hidden min-w-0 items-center gap-1.5 text-muted lg:flex">
                <SourceIcon source={l.source} className="text-faint" />
                <span className="truncate">{SOURCE_LABEL[l.source]}</span>
              </span>
              <span className="hidden md:block">
                <StatusBadge status={l.status} />
              </span>
              <span className="num hidden text-right text-[14px] text-muted md:block">{fmtDateTime(l.created_at, tz)}</span>
              <span className="num hidden text-right text-[14px] md:block">
                <Response l={l} now={now} slaMinutes={slaMinutes} next={nextTask[l.id]} visit={nextVisit[l.id]} tz={tz} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
