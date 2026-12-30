import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { inSetup } from "@/lib/setup";
import { SetupList } from "./_components/setup-list";
import { requireMember } from "@/lib/auth";
import { leadScope } from "@/lib/permissions";
import { adminDb } from "@/lib/supabase/admin";
import { resolveSettings } from "@/lib/settings";
import { LEAD_STATUSES, STATUS_LABEL, type Lead, type LeadStatus, type TaskKind } from "@/lib/types";
import { EmptyState, PageHeader, SegmentedLinks, StatTiles, UnderlineTabs, fmtDuration, money } from "@/components/ui";
import { WaitingQueue } from "./_components/waiting-queue";
import { LeadList } from "./_components/lead-list";
import { LeadBoard, type ColumnTotals } from "./_components/lead-board";
import { AddLeadPanel } from "./_components/add-lead-panel";
import { ageMs, leadsHref, targetMs, toPeople, type LeadsParams } from "./_components/shared";

export const metadata: Metadata = { title: "Leads" };

const LIST_LIMIT = 200;
const BOARD_LIMIT = 400;

/** Milliseconds between UTC and the wall clock in `tz` at instant `t`. */
function tzOffset(t: number, tz: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(new Date(t))
      .map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return wall - Math.floor(t / 1000) * 1000;
}

/** Start of today and of this week (Monday) in the org's time zone, as epoch ms. */
function dayAndWeekStart(now: number, tz: string) {
  const off = tzOffset(now, tz);
  const wall = new Date(now + off);
  const wallMidnight = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate());
  const sinceMonday = (wall.getUTCDay() + 6) % 7;
  return { today: wallMidnight - off, week: wallMidnight - sinceMonday * 86_400_000 - off };
}

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; add?: string; view?: string; who?: string }> }) {
  const { org, user, perms, membership } = await requireMember();
  const settings = resolveSettings(org.settings);
  const scope = leadScope(perms, user.id);
  // Someone still setting their company up goes on where they left off, unless they chose "Finish later".
  if (membership.role !== "staff" && inSetup(org) && !org.settings.setup?.later) redirect("/onboarding");
  const { status, q, add, view: viewParam, who: whoParam } = await searchParams;
  const who = whoParam === "mine" || whoParam === "none" ? whoParam : undefined;
  const view = viewParam === "board" ? "board" : "list";
  const db = adminDb();

  // The list honours the status tab; the board always shows every status.
  let query = db
    .from("leads")
    .select("*")
    .eq("org_id", org.id)
    .order("created_at", { ascending: false })
    .limit(view === "board" ? BOARD_LIMIT : LIST_LIMIT);
  if (view === "list") {
    if (status === "open") query = query.not("status", "in", "(booked,lost)");
    else if (status && (LEAD_STATUSES as readonly string[]).includes(status)) query = query.eq("status", status);
  }
  if (who === "mine") query = query.eq("assigned_to", user.id);
  else if (who === "none") query = query.is("assigned_to", null);
  if (scope) query = query.or(scope);
  if (q) {
    const term = q.replace(/[%,()]/g, "");
    // Numbers are saved as +15125550100 but shown as (512) 555-0100, so match on the digits.
    const digits = /[a-z@]/i.test(term) ? "" : term.replace(/\D/g, "");
    query = query.or([`name.ilike.%${term}%`, `email.ilike.%${term}%`, digits.length >= 3 ? `phone.ilike.%${digits}%` : null].filter(Boolean).join(","));
  }
  let waitingQuery = db
    .from("leads")
    .select("*", { count: "exact" })
    .eq("org_id", org.id)
    .eq("status", "new")
    .is("handed_off_at", null)
    .is("first_human_contact_at", null);
  if (who === "mine") waitingQuery = waitingQuery.eq("assigned_to", user.id);
  else if (who === "none") waitingQuery = waitingQuery.is("assigned_to", null);
  if (scope) waitingQuery = waitingQuery.or(scope);
  let statusQuery = db.from("leads").select("status, created_at, booked_at, job_value, quote_amount").eq("org_id", org.id);
  if (scope) statusQuery = statusQuery.or(scope);
  const [{ data }, { data: statusRows }, { data: waitingRows, count: waitingCount }, { data: memberRows }] = await Promise.all([
    query,
    statusQuery.limit(5000),
    waitingQuery.order("created_at", { ascending: true }).limit(50),
    db.from("memberships").select("user_id, full_name, email").eq("org_id", org.id),
  ]);
  const { data: taskRows } = await db.from("tasks").select("lead_id, kind, due_at").eq("org_id", org.id).is("done_at", null).order("due_at", { ascending: true }).limit(2000);
  const nextTask: Record<string, { kind: TaskKind; due_at: string }> = {};
  for (const t of (taskRows ?? []) as Array<{ lead_id: string; kind: TaskKind; due_at: string }>) nextTask[t.lead_id] ??= t;
  const { data: visitRows } = await db
    .from("appointments")
    .select("lead_id, starts_at, ends_at")
    .eq("org_id", org.id)
    .eq("status", "scheduled")
    .gte("ends_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(2000);
  const { data: missedRows } = await db
    .from("calls")
    .select("lead_id, recovered_at")
    .eq("org_id", org.id)
    .eq("missed", true)
    .not("lead_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(2000);
  const recovery: Record<string, "recovered" | "missed"> = {};
  for (const c of (missedRows ?? []) as Array<{ lead_id: string; recovered_at: string | null }>) {
    if (c.recovered_at) recovery[c.lead_id] = "recovered";
    else recovery[c.lead_id] ??= "missed";
  }
  const nextVisit: Record<string, { starts_at: string; ends_at: string }> = {};
  for (const v of (visitRows ?? []) as Array<{ lead_id: string; starts_at: string; ends_at: string }>) nextVisit[v.lead_id] ??= v;
  const people = toPeople(memberRows ?? []);
  const leads = (data ?? []) as Lead[];
  const waiting = (waitingRows ?? []) as Lead[];
  const waitingTotal = waitingCount ?? waiting.length;
  type Row = { status: LeadStatus; created_at: string; booked_at: string | null; job_value: number | null; quote_amount: number | null };
  const rows = (statusRows ?? []) as Row[];

  const now = Date.now();
  const { today, week } = dayAndWeekStart(now, org.timezone);
  const counts: Record<string, number> = {};
  const totals: ColumnTotals = {};
  let newToday = 0;
  let bookedWeekValue = 0;
  let bookedWeekCount = 0;
  for (const r of rows) {
    counts[r.status] = (counts[r.status] ?? 0) + 1;
    const t = (totals[r.status] ??= { count: 0, value: 0 });
    t.count += 1;
    t.value += (r.status === "booked" ? (r.job_value ?? r.quote_amount) : r.quote_amount) ?? 0;
    if (new Date(r.created_at).getTime() >= today) newToday += 1;
    if (r.status === "booked" && r.booked_at && new Date(r.booked_at).getTime() >= week) {
      bookedWeekCount += 1;
      bookedWeekValue += r.job_value ?? 0;
    }
  }
  const total = rows.length;
  const openCount = total - (counts.booked ?? 0) - (counts.lost ?? 0);

  const longest = waiting[0] ? ageMs(waiting[0].created_at, now) : 0;
  const overdue = waiting.filter((l) => ageMs(l.created_at, now) > targetMs(l, settings.slaMinutes)).length;

  const current: LeadsParams = { view, status: view === "list" ? status : undefined, q, who };
  const closeAdd = leadsHref(current);

  return (
    <div>
      <PageHeader
        title="Leads"
        finding={
          waitingTotal ? (
            <>
              <span className="text-ink" style={{ fontWeight: 500 }}>
                {waitingTotal} waiting
              </span>
              {" · "}longest <span className="num">{fmtDuration(longest)}</span>
              {overdue ? (
                <span className="text-negative">
                  {" · "}
                  {overdue} past the target
                </span>
              ) : (
                " · all within target"
              )}
            </>
          ) : (
            "Everyone who got in touch has been contacted."
          )
        }
        actions={
          <>
            <SegmentedLinks
              label="Layout"
              items={[
                { href: leadsHref({ ...current, view: "list", status }), label: "List", active: view === "list" },
                { href: leadsHref({ ...current, view: "board", status: undefined }), label: "Board", active: view === "board" },
              ]}
            />
            <Link href={add ? closeAdd : leadsHref(current, { add: "1" })} className="btn-primary" scroll={false}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M7 2v10M2 7h10" />
              </svg>
              Add a lead
            </Link>
          </>
        }
      />

      <div className="space-y-8">
        {membership.role !== "staff" ? <SetupList org={org} /> : null}
        <StatTiles
          items={[
            {
              label: "Waiting now",
              tone: waitingTotal ? "wait" : "calm",
              icon: <TileIcon d="M3 2.5h2.5l1.2 3-1.5 1a8 8 0 0 0 4.3 4.3l1-1.5 3 1.2V13a1 1 0 0 1-1 1A11.5 11.5 0 0 1 2 3.5a1 1 0 0 1 1-1Z" />,
              value: waitingTotal,
              hint: waitingTotal ? `Longest ${fmtDuration(longest)}` : "Nobody waiting",
            },
            {
              label: "Past target",
              tone: overdue ? "late" : "calm",
              icon: <TileIcon d="M8 4.5V8l2.5 1.5M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z" />,
              value: <span className={overdue ? "text-negative" : undefined}>{overdue}</span>,
              hint: `Target ${settings.slaMinutes} min · urgent 10 min`,
            },
            {
              label: "New today",
              tone: "new",
              icon: <TileIcon d="M8 3v10M3 8h10" />,
              value: newToday,
              hint: `${openCount} open in total`,
            },
            {
              label: "Booked this week",
              tone: "money",
              icon: <TileIcon d="m3.5 8.5 3 3 6-7" />,
              value: perms.reports ? money(bookedWeekValue) : bookedWeekCount,
              hint: perms.reports ? `${bookedWeekCount} ${bookedWeekCount === 1 ? "job" : "jobs"} since Monday` : `${bookedWeekCount === 1 ? "Job" : "Jobs"} since Monday`,
            },
          ]}
        />

        <WaitingQueue waiting={waiting} total={waitingTotal} slaMinutes={settings.slaMinutes} now={now} people={people} />

        <section aria-labelledby="all-h" className="space-y-4">
          <h2 id="all-h" className="sr-only">
            All leads
          </h2>

          {view === "list" ? (
            <UnderlineTabs
              label="Filter by status"
              items={[
                { key: "", label: "All", n: total },
                { key: "open", label: "Open", n: openCount },
                ...LEAD_STATUSES.map((s) => ({ key: s as string, label: STATUS_LABEL[s], n: counts[s] ?? 0 })),
              ].map((t) => ({
                href: leadsHref(current, { status: t.key || undefined }),
                label: t.label,
                count: t.n,
                active: (status ?? "") === t.key,
              }))}
            />
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
            <SegmentedLinks
              label="Whose leads"
              items={[
                { href: leadsHref(current, { who: undefined }), label: "Everyone", active: !who },
                { href: leadsHref(current, { who: "mine" }), label: "Mine", active: who === "mine" },
                { href: leadsHref(current, { who: "none" }), label: "Unassigned", active: who === "none" },
              ]}
            />
            <form className="relative w-full sm:w-80" role="search">
              {view === "board" ? <input type="hidden" name="view" value="board" /> : null}
              {view === "list" && status ? <input type="hidden" name="status" value={status} /> : null}
              {who ? <input type="hidden" name="who" value={who} /> : null}
              <label htmlFor="lead-search" className="sr-only">
                Search leads
              </label>
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
              >
                <circle cx="7" cy="7" r="4.5" />
                <path d="M10.5 10.5L14 14" />
              </svg>
              <input id="lead-search" name="q" type="search" defaultValue={q} placeholder="Search name, phone or email" className="input pl-9" />
            </form>
            </div>
            <span className="num text-[13px] text-faint">
              {leads.length} {leads.length === 1 ? "lead" : "leads"}
              {q ? ` matching “${q}”` : ""}
              {leads.length === (view === "board" ? BOARD_LIMIT : LIST_LIMIT) ? " (newest shown)" : ""}
              {q ? (
                <>
                  {" · "}
                  <Link href={leadsHref(current, { q: undefined })} className="link">
                    Clear
                  </Link>
                </>
              ) : null}
            </span>
          </div>

          {view === "board" ? (
            total ? (
              <LeadBoard leads={leads} totals={totals} now={now} slaMinutes={settings.slaMinutes} q={q} people={people} />
            ) : (
              <NoLeads addHref={leadsHref(current, { add: "1" })} />
            )
          ) : leads.length ? (
            <LeadList leads={leads} now={now} tz={org.timezone} slaMinutes={settings.slaMinutes} people={people} nextTask={nextTask} nextVisit={nextVisit} recovery={recovery} />
          ) : q || status || who ? (
            <EmptyState
              title="No leads match this filter"
              action={
                <Link href="/leads" className="btn-secondary btn-sm">
                  Show all leads
                </Link>
              }
            >
              Try a different name, phone number or status.
            </EmptyState>
          ) : (
            <NoLeads addHref={leadsHref(current, { add: "1" })} />
          )}
        </section>
      </div>

      {add ? <AddLeadPanel closeHref={closeAdd} /> : null}
    </div>
  );
}

function TileIcon({ d }: { d: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

function NoLeads({ addHref }: { addHref: string }) {
  return (
    <EmptyState
      title="No leads yet"
      action={
        <Link href={addHref} className="btn-primary btn-sm" scroll={false}>
          Add a lead
        </Link>
      }
    >
      Share your enquiry form or connect your phone number in Settings, and every enquiry will land here.
    </EmptyState>
  );
}
