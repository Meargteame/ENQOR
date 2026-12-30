import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { resolveSettings } from "@/lib/settings";
import { DECLINE_LABEL, SOURCE_LABEL, type DeclineReason, type Lead, type LeadSource, type Quote } from "@/lib/types";
import { EmptyState, Meter, PageHeader, SegmentedLinks, StatTiles, fmtDuration, money } from "@/components/ui";
import { KpiStrip, type Kpi } from "./_components/kpi-strip";
import { BarRows, CHART, DailyChart, Swatch, type DayPoint } from "./_components/charts";
import { addDays, dayKey, shortDay, startOfDay } from "./_components/time";
import { PanelHead } from "./_components/panel-head";
import { Funnel } from "./_components/funnel";
import { RoiCard, SummaryCard } from "./_components/roi-card";
import { QuoteStats, type QuoteFigures } from "./_components/quote-stats";
import { AdTable } from "./_components/ad-table";
import { adRows, type Origin } from "@/lib/ad-source-rules";
import { adNumbers } from "@/lib/ad-sources";
import { TeamTable, type TeamRow } from "./_components/team-table";
import { toPeople } from "../leads/_components/shared";
import { quoteLow } from "@/lib/workflows/rules";
import { isStopped } from "@/lib/workflows/spam-calls";
import { previewWeeklySummaryAction, saveRoiCostAction, setWeeklySummaryAction } from "../actions";

export const metadata: Metadata = { title: "Reports" };

const RANGES = [7, 30, 90];
const PAGE = 1000; // PostgREST returns at most 1000 rows per request; page through.
const CAP = 20_000;

type LeadRow = Pick<
  Lead,
  | "id"
  | "source"
  | "status"
  | "lost_reason"
  | "created_at"
  | "first_response_at"
  | "first_human_contact_at"
  | "quote_sent_at"
  | "quote_amount"
  | "job_value"
  | "assigned_to"
  | "booked_at"
>;
type MsgRow = { lead_id: string | null; direction: "inbound" | "outbound"; automated: boolean; created_at: string };
type CallRow = { to_number: string; dial_status: string | null; missed: boolean; recovered_at: string | null; lead_id: string | null; created_at: string; first_callback_at: string | null };

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < CAP; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

const value = (l: LeadRow) => Number(l.job_value ?? l.quote_amount ?? 0);
const ms = (a: string, b: string) => +new Date(b) - +new Date(a);

/** Every figure on the page for one window of leads (by created_at) and events (by their own time). */
function measure(leads: LeadRow[], msgsInWindow: MsgRow[], callsInWindow: CallRow[], byLead: Map<string, MsgRow[]>) {
  const booked = leads.filter((l) => l.status === "booked");
  const lost = leads.filter((l) => l.status === "lost");
  const missed = callsInWindow.filter((c) => c.missed);

  // Conservative attribution: booked AND (came from a missed call, OR the customer
  // replied after an automated message).
  const recovered = booked.filter((l) => {
    if (l.source === "missed_call") return true;
    const lm = byLead.get(l.id) ?? [];
    const firstAuto = lm.filter((m) => m.direction === "outbound" && m.automated).map((m) => m.created_at).sort()[0];
    return Boolean(firstAuto && lm.some((m) => m.direction === "inbound" && m.created_at > firstAuto));
  });

  const firstAuto = leads
    .map((l) => (byLead.get(l.id) ?? []).filter((m) => m.direction === "outbound" && m.automated).map((m) => m.created_at).sort()[0])
    .map((at, i) => (at ? ms(leads[i].created_at, at) : null))
    .filter((x): x is number => x !== null && x >= 0);

  return {
    leads,
    booked,
    lost,
    open: leads.length - booked.length - lost.length,
    bookedValue: booked.reduce((s, l) => s + value(l), 0),
    recovered,
    recoveredValue: recovered.reduce((s, l) => s + value(l), 0),
    firstReply: median(leads.filter((l) => l.first_response_at).map((l) => ms(l.created_at, l.first_response_at!))),
    firstPerson: median(leads.filter((l) => l.first_human_contact_at).map((l) => ms(l.created_at, l.first_human_contact_at!))),
    firstAuto: median(firstAuto),
    // Win-back texts belong to no lead and have their own page.
    autoSent: msgsInWindow.filter((m) => m.lead_id && m.direction === "outbound" && m.automated).length,
    missed,
    missedReached: missed.filter((c) => c.recovered_at).length,
  };
}

function countDelta(cur: number, prev: number): Kpi["delta"] {
  const d = cur - prev;
  return { text: d === 0 ? "No change" : `${d > 0 ? "+" : "−"}${Math.abs(d).toLocaleString("en-US")}`, dir: d > 0 ? "up" : d < 0 ? "down" : "flat" };
}
function moneyDelta(cur: number, prev: number): Kpi["delta"] {
  const d = cur - prev;
  return { text: d === 0 ? "No change" : `${d > 0 ? "+" : "−"}${money(Math.abs(d))}`, dir: d > 0 ? "up" : d < 0 ? "down" : "flat" };
}
function timeDelta(cur: number | null, prev: number | null): Kpi["delta"] {
  if (cur === null || prev === null) return null;
  const d = cur - prev;
  if (Math.abs(d) < 1000) return { text: "No change", dir: "flat" };
  return { text: `${fmtDuration(Math.abs(d))} ${d < 0 ? "faster" : "slower"}`, dir: d > 0 ? "up" : "down" };
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const nice = (r: string) => r.charAt(0).toUpperCase() + r.slice(1).replace(/_/g, " ");

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const { org, membership, perms } = await requireMember();
  if (!perms.reports) {
    return (
      <div>
        <PageHeader title="Reports" />
        <EmptyState title="Reports are for owners and admins here">Ask an owner or admin if you need the numbers.</EmptyState>
      </div>
    );
  }
  const tz = org.timezone || "UTC";
  const settings = resolveSettings(org.settings);
  const asked = Number((await searchParams).days);
  const days = RANGES.includes(asked) ? asked : 30;

  // The period is `days` calendar days ending today, in the business's time zone.
  const today = dayKey(Date.now(), tz);
  const firstDay = addDays(today, -(days - 1));
  const start = startOfDay(firstDay, tz);
  const prevStart = startOfDay(addDays(firstDay, -days), tz);
  const since = new Date(prevStart).toISOString();
  const db = adminDb();

  const [allLeads, allMsgs, everyCall] = await Promise.all([
    fetchAll<LeadRow>((a, b) =>
      db
        .from("leads")
        .select("id, source, status, lost_reason, created_at, first_response_at, first_human_contact_at, quote_sent_at, quote_amount, job_value, assigned_to, booked_at")
        .eq("org_id", org.id)
        .gte("created_at", since)
        .order("created_at")
        .range(a, b),
    ),
    fetchAll<MsgRow>((a, b) =>
      db
        .from("messages")
        .select("lead_id, direction, automated, created_at")
        .eq("org_id", org.id)
        .eq("audience", "customer")
        .gte("created_at", since)
        .order("created_at")
        .range(a, b),
    ),
    fetchAll<CallRow>((a, b) =>
      db.from("calls").select("to_number, dial_status, missed, recovered_at, lead_id, created_at, first_callback_at").eq("org_id", org.id).gte("created_at", since).order("created_at").range(a, b),
    ),
  ]);

  // Junk calls ENQOR stopped aren't calls the business got.
  const allCalls = everyCall.filter((c) => !isStopped(c.dial_status));

  // ---- Module 6 data: 12-week trend, quotes, people ----------------------------------------
  const WEEKS = 12;
  const dow = (key: string) => new Date(`${key}T12:00:00Z`).getUTCDay();
  const weekOf = (key: string) => addDays(key, -((dow(key) + 6) % 7));
  const thisWeek = weekOf(today);
  const trendFirst = addDays(thisWeek, -7 * (WEEKS - 1));
  const startIso = new Date(start).toISOString();
  const nowIso = new Date().toISOString();
  const [trendLeads, quoteRows, openQuoteRows, memberRows, actorEvents, doneTasks, overdueTasks, lastSummary] = await Promise.all([
    fetchAll<{ created_at: string; status: string }>((a, b) =>
      db.from("leads").select("created_at, status").eq("org_id", org.id).gte("created_at", new Date(startOfDay(trendFirst, tz)).toISOString()).order("created_at").range(a, b),
    ),
    fetchAll<Quote>((a, b) => db.from("quotes").select("*").eq("org_id", org.id).gte("sent_at", startIso).order("sent_at").range(a, b)),
    fetchAll<Pick<Quote, "options">>((a, b) => db.from("quotes").select("options").eq("org_id", org.id).eq("status", "sent").order("sent_at").range(a, b)),
    db.from("memberships").select("user_id, full_name, email, role, notify_email").eq("org_id", org.id).then((r) => r.data ?? []),
    fetchAll<{ type: string; actor_user_id: string }>((a, b) =>
      db
        .from("lead_events")
        .select("type, actor_user_id")
        .eq("org_id", org.id)
        .gte("created_at", startIso)
        .in("type", ["contact_attempt", "manual_sms", "quote_sent"])
        .not("actor_user_id", "is", null)
        .order("created_at")
        .range(a, b),
    ),
    fetchAll<{ done_by: string | null }>((a, b) => db.from("tasks").select("done_by").eq("org_id", org.id).gte("done_at", startIso).order("done_at").range(a, b)),
    fetchAll<{ assigned_to: string | null }>((a, b) =>
      db.from("tasks").select("assigned_to").eq("org_id", org.id).is("done_at", null).lt("due_at", nowIso).order("due_at").range(a, b),
    ),
    db.from("weekly_summaries").select("created_at").eq("org_id", org.id).order("created_at", { ascending: false }).limit(1).then((r) => r.data?.[0] ?? null),
  ]);

  // Null until ad tracking's migration has run: the panel then stays away.
  const numbers = await adNumbers(org.id);
  const origins = numbers ? await fetchAll<Origin>((a, b) => db.from("lead_origins").select("lead_id, number_id, name").eq("org_id", org.id).gte("created_at", startIso).order("created_at").range(a, b)) : [];

  const byLead = new Map<string, MsgRow[]>();
  for (const m of allMsgs) if (m.lead_id) byLead.set(m.lead_id, [...(byLead.get(m.lead_id) ?? []), m]);
  const inCur = (iso: string) => +new Date(iso) >= start;

  const cur = measure(
    allLeads.filter((l) => inCur(l.created_at)),
    allMsgs.filter((m) => inCur(m.created_at)),
    allCalls.filter((c) => inCur(c.created_at)),
    byLead,
  );
  const prev = measure(
    allLeads.filter((l) => !inCur(l.created_at)),
    allMsgs.filter((m) => !inCur(m.created_at)),
    allCalls.filter((c) => !inCur(c.created_at)),
    byLead,
  );
  // Only compare when the previous period really existed: there was data in it, or the account already did.
  const compare = prev.leads.length > 0 || +new Date(org.created_at) <= prevStart;
  const cmp = <T,>(d: T) => (compare ? d : null);

  // ---- Enquiries per day --------------------------------------------------------------
  const perDay = new Map<string, DayPoint>();
  for (let i = 0; i < days; i++) {
    const key = addDays(firstDay, i);
    perDay.set(key, { key, label: shortDay(key), total: 0, booked: 0 });
  }
  for (const l of cur.leads) {
    const p = perDay.get(dayKey(l.created_at, tz));
    if (!p) continue;
    p.total++;
    if (l.status === "booked") p.booked++;
  }
  const daily = [...perDay.values()];
  const busiest = daily.reduce((b, d) => (d.total > b.total ? d : b), daily[0]);

  // ---- Funnel (each step counts leads that reached it or a later one) --------------------
  const quoted = cur.leads.filter((l) => l.quote_sent_at || l.status === "quote_sent" || l.status === "booked");
  const reached = cur.leads.filter((l) => l.first_human_contact_at || quoted.includes(l));
  const funnel = [
    { key: "enq", label: "Enquiries", value: cur.leads.length },
    { key: "reached", label: "Reached by a person", value: reached.length },
    { key: "quoted", label: "Quote sent", value: quoted.length },
    { key: "booked", label: "Booked", value: cur.booked.length },
  ];

  // ---- Minutes to the first person -------------------------------------------------------
  const BUCKETS = [
    { key: "lt5", label: "Under 5 min", lo: 0, hi: 5 },
    { key: "5-15", label: "5–15 min", lo: 5, hi: 15 },
    { key: "15-60", label: "15–60 min", lo: 15, hi: 60 },
    { key: "1-4h", label: "1–4 hours", lo: 60, hi: 240 },
    { key: "gt4h", label: "Over 4 hours", lo: 240, hi: Infinity },
  ];
  const minutes = cur.leads.filter((l) => l.first_human_contact_at).map((l) => Math.max(0, ms(l.created_at, l.first_human_contact_at!)) / 60_000);
  const notYet = cur.leads.length - minutes.length;
  const dist = [
    ...BUCKETS.map((b) => ({ key: b.key, label: b.label, value: minutes.filter((m) => m >= b.lo && m < b.hi).length })),
    { key: "never", label: "Not reached yet", value: notYet },
  ];
  const distMax = Math.max(...dist.map((d) => d.value));

  // ---- Sources --------------------------------------------------------------------------
  const sources = Object.entries(
    cur.leads.reduce<Record<string, { total: number; booked: number; value: number }>>((acc, l) => {
      acc[l.source] ??= { total: 0, booked: 0, value: 0 };
      acc[l.source].total++;
      if (l.status === "booked") {
        acc[l.source].booked++;
        acc[l.source].value += value(l);
      }
      return acc;
    }, {}),
  ).sort((a, b) => b[1].total - a[1].total);
  const maxSource = Math.max(1, ...sources.map(([, v]) => v.total));

  const lostReasons = Object.entries(
    cur.lost.reduce<Record<string, number>>((acc, l) => {
      const r = l.lost_reason ?? "other";
      acc[r] = (acc[r] ?? 0) + 1;
      return acc;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);
  const maxLost = Math.max(1, ...lostReasons.map(([, n]) => n));


  // ---- Missed-call recovery, per caller (a person who called three times counts once) ----------
  const leadById = new Map(allLeads.map((l) => [l.id, l]));
  const callerCalls = new Map<string, CallRow[]>();
  for (const c of allCalls) if (c.missed && c.lead_id && inCur(c.created_at)) callerCalls.set(c.lead_id, [...(callerCalls.get(c.lead_id) ?? []), c]);
  const callers = [...callerCalls.entries()];
  const firstMissed = (cs: CallRow[]) => cs.map((c) => c.created_at).sort()[0];
  const textedBack = callers.filter(([id, cs]) => (byLead.get(id) ?? []).some((m) => m.direction === "outbound" && m.automated && m.created_at >= firstMissed(cs))).length;
  const calledBack = callers.filter(([, cs]) => cs.some((c) => c.first_callback_at)).length;
  const reachedCallers = callers.filter(([, cs]) => cs.some((c) => c.recovered_at)).length;
  const bookedCallers = callers.map(([id]) => leadById.get(id)).filter((l): l is LeadRow => l?.status === "booked");
  const callbackMs = median(
    callers
      .map(([, cs]) => {
        const f = cs.map((c) => c.first_callback_at).filter((x): x is string => Boolean(x)).sort()[0];
        return f ? ms(firstMissed(cs), f) : null;
      })
      .filter((x): x is number => x !== null && x >= 0),
  );
  const recoverySteps = [
    { key: "missed", label: "Missed callers", value: callers.length },
    { key: "texted", label: "Texted back", value: textedBack },
    { key: "called", label: "Called back", value: calledBack },
    { key: "reached", label: "Reached (call or reply)", value: reachedCallers },
    { key: "booked", label: "Booked", value: bookedCallers.length, note: money(bookedCallers.reduce((s, l) => s + value(l), 0)) },
  ];

  // ---- Week by week (always the last 12 weeks, Monday to Sunday) ---------------------------
  const weekPoints = new Map<string, DayPoint>();
  for (let i = 0; i < WEEKS; i++) {
    const key = addDays(trendFirst, 7 * i);
    weekPoints.set(key, { key, label: shortDay(key), total: 0, booked: 0 });
  }
  for (const l of trendLeads) {
    const p = weekPoints.get(weekOf(dayKey(l.created_at, tz)));
    if (!p) continue;
    p.total++;
    if (l.status === "booked") p.booked++;
  }
  const weekly = [...weekPoints.values()];
  const fullWeeks = weekly.slice(0, -1);
  const avgWeek = fullWeeks.reduce((s, w) => s + w.total, 0) / Math.max(1, fullWeeks.length);
  const trendTotal = weekly.reduce((s, w) => s + w.total, 0);
  const trendBooked = weekly.reduce((s, w) => s + w.booked, 0);

  // ---- Quotes sent in the period ----------------------------------------------------------
  const qs = quoteRows.filter((q) => q.decline_reason !== "replaced");
  const qAccepted = qs.filter((q) => q.status === "accepted");
  const qDeclined = qs.filter((q) => q.status === "declined");
  const wonAmount = (q: Quote) => Number((q.chosen_option != null ? q.options[q.chosen_option]?.amount : quoteLow(q.options)) ?? 0);
  const mixCount = { low: 0, mid: 0, top: 0 };
  for (const q of qAccepted) {
    if (q.options.length < 2 || q.chosen_option == null) continue;
    mixCount[q.chosen_option === 0 ? "low" : q.chosen_option === q.options.length - 1 ? "top" : "mid"]++;
  }
  const reasonCount = qDeclined.reduce<Record<string, number>>((acc, q) => {
    const r = q.decline_reason ?? "other";
    acc[r] = (acc[r] ?? 0) + 1;
    return acc;
  }, {});
  const quoteFigures: QuoteFigures = {
    sent: qs.length,
    accepted: qAccepted.length,
    declined: qDeclined.length,
    expired: qs.filter((q) => q.status === "expired").length,
    open: qs.filter((q) => q.status === "sent").length,
    wonValue: qAccepted.reduce((s, q) => s + wonAmount(q), 0),
    avgWon: qAccepted.length ? qAccepted.reduce((s, q) => s + wonAmount(q), 0) / qAccepted.length : null,
    pipelineCount: openQuoteRows.length,
    pipelineValue: openQuoteRows.reduce((s, q) => s + (quoteLow(q.options) ?? 0), 0),
    mix: [
      { key: "low", label: "Lowest price", value: mixCount.low },
      { key: "mid", label: "Middle option", value: mixCount.mid },
      { key: "top", label: "Highest price", value: mixCount.top },
    ].filter((m) => m.key !== "mid" || m.value > 0),
    reasons: Object.entries(reasonCount)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => ({ key: k, label: DECLINE_LABEL[k as DeclineReason] ?? nice(k), value: v })),
  };

  const ads = numbers && adRows(numbers, origins, cur.leads.map((l) => ({ id: l.id, status: l.status, value: value(l) })), allCalls.filter((c) => inCur(c.created_at)), days);

  // ---- By teammate ------------------------------------------------------------------------
  const people = toPeople(memberRows);
  const count = <T,>(xs: T[], f: (x: T) => boolean) => xs.reduce((n, x) => n + (f(x) ? 1 : 0), 0);
  const teamRow = (key: string, leads: LeadRow[], uid: string | null): TeamRow => {
    const booked = leads.filter((l) => l.status === "booked");
    return {
      key,
      person: uid ? (people[uid] ?? null) : null,
      name: uid ? (people[uid]?.name ?? "Former teammate") : "Not assigned",
      leads: leads.length,
      medianReach: median(leads.filter((l) => l.first_human_contact_at).map((l) => Math.max(0, ms(l.created_at, l.first_human_contact_at!)))),
      touches: uid ? count(actorEvents, (e) => e.actor_user_id === uid && e.type !== "quote_sent") : 0,
      quotes: uid ? count(actorEvents, (e) => e.actor_user_id === uid && e.type === "quote_sent") : 0,
      booked: booked.length,
      bookedValue: booked.reduce((s, l) => s + value(l), 0),
      tasksDone: uid ? count(doneTasks, (t) => t.done_by === uid) : 0,
      tasksOverdue: uid ? count(overdueTasks, (t) => t.assigned_to === uid) : 0,
    };
  };
  const unassigned = cur.leads.filter((l) => !l.assigned_to);
  const teamRows: TeamRow[] = [
    ...memberRows.map((m) => teamRow(m.user_id, cur.leads.filter((l) => l.assigned_to === m.user_id), m.user_id)),
    ...(unassigned.length ? [teamRow("none", unassigned, null)] : []),
  ].sort((a, b) => (a.person ? 0 : 1) - (b.person ? 0 : 1) || b.bookedValue - a.bookedValue || b.leads - a.leads);
  const summaryRecipients = memberRows.filter((m) => m.email && m.notify_email && (m.role === "owner" || m.role === "admin")).length;
  const canEdit = membership.role !== "staff";

  const compareLabel = `vs previous ${days} days`;
  const kpis: Kpi[] = [
    { label: "Enquiries", value: cur.leads.length, hint: `${cur.open} still open`, delta: cmp(countDelta(cur.leads.length, prev.leads.length)) },
    {
      label: "Booked",
      value: cur.booked.length,
      hint: `${pct(cur.booked.length, cur.leads.length)} of enquiries · ${money(cur.bookedValue)}`,
      delta: cmp(countDelta(cur.booked.length, prev.booked.length)),
    },
    {
      label: "Recovered by follow-up",
      value: <span className="text-data">{money(cur.recoveredValue)}</span>,
      hint: `${cur.recovered.length} ${cur.recovered.length === 1 ? "job" : "jobs"}`,
      delta: cmp(moneyDelta(cur.recoveredValue, prev.recoveredValue)),
    },
    { label: "Lost", value: cur.lost.length, hint: `${pct(cur.lost.length, cur.leads.length)} of enquiries`, delta: cmp(countDelta(cur.lost.length, prev.lost.length)) },
    { label: "Median first reply", value: fmtDuration(cur.firstReply), hint: "Automatic or by a person", delta: cmp(timeDelta(cur.firstReply, prev.firstReply)) },
    { label: "Median first person to reach them", value: fmtDuration(cur.firstPerson), delta: cmp(timeDelta(cur.firstPerson, prev.firstPerson)) },
    { label: "Automatic messages sent", value: cur.autoSent, hint: "Replies and follow-ups", delta: cmp(countDelta(cur.autoSent, prev.autoSent)) },
    { label: "Missed calls", value: cur.missed.length, hint: `${cur.missedReached} called back or replied`, delta: cmp(countDelta(cur.missed.length, prev.missed.length)) },
  ];

  const empty = cur.leads.length === 0;
  const late = cur.firstPerson != null && cur.firstPerson > settings.slaMinutes * 60_000;
  const Delta = ({ d }: { d: Kpi["delta"] }) =>
    d ? (
      <span className="num block text-[12px] text-muted" title={compareLabel}>
        <span aria-hidden="true" className="mr-1 text-[9px]">{d.dir === "up" ? "▲" : d.dir === "down" ? "▼" : "■"}</span>
        {d.text} <span className="text-faint">{compareLabel}</span>
      </span>
    ) : null;
  const ico = (d: string) => (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        finding={
          <>
            Last {days} days: <span className="num text-ink">{cur.leads.length}</span> {cur.leads.length === 1 ? "enquiry" : "enquiries"},{" "}
            <span className="num text-ink">{cur.booked.length}</span> booked worth <span className="num text-ink">{money(cur.bookedValue)}</span>
            {cur.recovered.length ? (
              <>
                , of which <span className="num text-data">{money(cur.recoveredValue)}</span> came from follow-up
              </>
            ) : null}
            .
          </>
        }
        actions={
          <SegmentedLinks
            label="Date range"
            items={RANGES.map((d) => ({ href: `/reports?days=${d}`, label: <span className="num">{d} days</span>, active: d === days }))}
          />
        }
      />

      <StatTiles
        items={[
          {
            label: "Enquiries",
            tone: "new",
            icon: ico("M2 9.5h3.2l1 1.8h3.6l1-1.8H14M2.6 9.5 4.3 3.6c.1-.4.5-.6.9-.6h5.6c.4 0 .8.2.9.6l1.7 5.9V12a1 1 0 0 1-1 1H3.6a1 1 0 0 1-1-1Z"),
            value: cur.leads.length,
            hint: (
              <>
                {cur.open} still open
                <Delta d={kpis[0].delta} />
              </>
            ),
          },
          {
            label: "Booked",
            tone: "money",
            icon: ico("m3.5 8.5 3 3 6-7"),
            value: money(cur.bookedValue),
            hint: (
              <>
                {cur.booked.length} {cur.booked.length === 1 ? "job" : "jobs"} · {pct(cur.booked.length, cur.leads.length)} of enquiries
                <Delta d={kpis[1].delta} />
              </>
            ),
          },
          {
            label: "Recovered by follow-up",
            tone: "repeat",
            icon: ico("M9 1.8 3.5 9h4L7 14.2 12.5 7h-4Z"),
            value: money(cur.recoveredValue),
            hint: (
              <>
                {cur.recovered.length} {cur.recovered.length === 1 ? "job" : "jobs"} won back
                <Delta d={kpis[2].delta} />
              </>
            ),
          },
          {
            label: "Time to reach them",
            tone: late ? "wait" : "calm",
            icon: ico("M8 4.5V8l2.5 1.5M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z"),
            value: fmtDuration(cur.firstPerson),
            hint: (
              <>
                Median · target {settings.slaMinutes} min
                <Delta d={kpis[5].delta} />
              </>
            ),
          },
        ]}
      />

      <KpiStrip compact items={[kpis[4], kpis[6], kpis[7], kpis[3]]} compareLabel={compare ? compareLabel : undefined} />

      {empty ? (
        <EmptyState title={`No enquiries in the last ${days} days.`}>
          Charts fill in as soon as calls, texts and form enquiries arrive. Try a longer range above.
        </EmptyState>
      ) : null}

      <div className="grid items-stretch gap-6 lg:grid-cols-3">
        <section className="panel relative flex flex-col overflow-hidden lg:col-span-2" aria-labelledby="funnel-h">
          <span className="halftone-corner" aria-hidden />
          <PanelHead id="funnel-h" title="From enquiry to booked job" aside={<span className="text-[13px] text-faint">Pills: share of the step before</span>} />
          <div className="relative flex flex-1 flex-col px-5 pt-5 pb-5">
            <Funnel stages={funnel} />
            <p className="mt-auto pt-5 text-[13px] text-faint">
              <span className="num text-ink">{pct(cur.booked.length, cur.leads.length)}</span> of enquiries were booked. Each step counts leads that reached it or a later one.
            </p>
          </div>
        </section>
        <div className="flex flex-col gap-6">
          <RoiCard
            days={days}
            recovered={cur.recoveredValue}
            jobs={cur.recovered.length}
            monthlyCost={settings.roi.monthlyCost}
            canEdit={canEdit}
            save={saveRoiCostAction}
          />
          <SummaryCard
            enabled={settings.weeklySummary.enabled}
            recipients={summaryRecipients}
            canEdit={canEdit}
            toggle={setWeeklySummaryAction}
            preview={previewWeeklySummaryAction}
            lastSent={lastSummary ? new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(new Date(lastSummary.created_at)) : null}
          />
        </div>
      </div>

      <div className="grid items-stretch gap-6 lg:grid-cols-3">
        <section className="panel flex flex-col lg:col-span-2 [&:has(#ot-week:checked)_[data-day]]:hidden [&:has(#ot-day:checked)_[data-week]]:hidden" aria-labelledby="over-h">
          <PanelHead
            id="over-h"
            title="Enquiries over time"
            aside={
              <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Swatch color={CHART.GREEN}>Booked</Swatch>
                <Swatch color={CHART.QUIET}>Not booked</Swatch>
                <span className="flex rounded-full bg-paper p-[3px]" role="radiogroup" aria-label="Group by">
                  {[
                    ["ot-day", "Per day", true],
                    ["ot-week", "Per week", false],
                  ].map(([id, label, on]) => (
                    <label
                      key={String(id)}
                      className="inline-flex h-7 cursor-pointer items-center rounded-full px-3 text-[12px] text-muted has-[:checked]:bg-white has-[:checked]:text-ink has-[:checked]:shadow-[0_0_0_1px_var(--color-line)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-data"
                    >
                      <input type="radio" name="ot" id={String(id)} defaultChecked={Boolean(on)} className="sr-only" />
                      {label}
                    </label>
                  ))}
                </span>
              </span>
            }
          />
          <div className="flex-1 px-5 pt-4 pb-5" data-day="">
              <p className="mb-3 text-[13px] text-faint">
                Busiest day <span className="text-ink">{busiest && busiest.total ? busiest.label : "—"}</span>
                {busiest && busiest.total ? (
                  <>
                    {" "}
                    with <span className="num text-ink">{busiest.total}</span>
                  </>
                ) : null}
                {" · "}
                <span className="num text-ink">{(cur.leads.length / days).toFixed(1)}</span> a day on average
              </p>
              <DailyChart data={daily} title={`Enquiries per day, last ${days} days`} />
          </div>
          <div className="flex-1 px-5 pt-4 pb-5" data-week="">
              <p className="mb-3 text-[13px] text-faint">
                Last {WEEKS} weeks, Monday to Sunday: <span className="num text-ink">{trendTotal}</span> {trendTotal === 1 ? "enquiry" : "enquiries"}, about{" "}
                <span className="num text-ink">{avgWeek.toFixed(1)}</span> a week · <span className="num text-ink">{pct(trendBooked, trendTotal)}</span> booked. This week so far:{" "}
                <span className="num text-ink">{weekly.at(-1)?.total ?? 0}</span>.
              </p>
              <DailyChart data={weekly} title={`Enquiries per week, last ${WEEKS} weeks`} unit="week" lastLabel="This week" />
          </div>
        </section>

        <section className="panel flex flex-col" aria-labelledby="missed-h">
          <PanelHead id="missed-h" title="Missed-call recovery" aside={<span className="num text-[13px] text-faint">Last {days} days</span>} />
          <div className="flex flex-1 flex-col px-5 py-4">
            <ol className="space-y-3.5">
              {recoverySteps.map((s) => (
                <li key={s.key}>
                  <div className="flex items-baseline justify-between gap-3 text-[14px]">
                    <span className="text-ink">{s.label}</span>
                    <span className="num text-ink">
                      {s.value}
                      <span className="ml-2 inline-block w-11 text-right text-[13px] text-faint">{s.key === "missed" ? "" : pct(s.value, callers.length)}</span>
                    </span>
                  </div>
                  <svg className="mt-1.5 block h-2 w-full" viewBox="0 0 100 4" preserveAspectRatio="none" role="img" aria-label={`${s.label}: ${s.value}`}>
                    <rect x="0" y="0" width="100" height="4" rx="1" fill="#f5f2ea" />
                    <rect x="0" y="0" width={callers.length ? (s.value / callers.length) * 100 : 0} height="4" rx="1" fill={s.key === "booked" ? CHART.GREEN : s.key === "missed" ? "#d9534a" : CHART.QUIET} />
                  </svg>
                  {s.key === "booked" && s.value ? <div className="num mt-1 text-right text-[13px] text-data">{s.note}</div> : null}
                </li>
              ))}
            </ol>
            <dl className="mt-auto flex items-baseline justify-between border-t border-rule pt-3 text-[13px]">
              <dt className="text-muted">Median time to call back</dt>
              <dd className="num text-ink">{callbackMs === null ? "—" : fmtDuration(callbackMs)}</dd>
            </dl>
          </div>
        </section>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="panel" aria-labelledby="speed-h">
          <PanelHead id="speed-h" title="Time until a person reached them" aside={<span className="text-[13px] text-faint">Leads</span>} />
          <div className="px-5 py-5">
            <BarRows
              title="Leads by time until a person reached them"
              max={distMax}
              rows={dist.map((d) => ({
                key: d.key,
                label: d.label,
                value: d.value,
                note: pct(d.value, cur.leads.length),
                color: d.key === "lt5" ? CHART.GREEN : d.key === "never" ? CHART.WAIT : CHART.QUIET,
              }))}
            />
            <p className="mt-5 text-[13px] text-faint">
              From the moment the enquiry arrived to the first call, text or email from a person. Your alert fires after {settings.slaMinutes} business minutes without one.
            </p>
          </div>
        </section>
        <section className="panel" aria-labelledby="lost-h">
          <PanelHead id="lost-h" title="Why leads were lost" aside={<span className="num text-[13px] text-faint">{cur.lost.length} lost</span>} />
          {lostReasons.length ? (
            <ul className="divide-y divide-rule px-5">
              {lostReasons.map(([r, n]) => (
                <li key={r} className="py-3">
                  <div className="flex items-baseline justify-between gap-3 text-[14px]">
                    <span className="text-ink">{nice(r)}</span>
                    <span className="num text-ink">
                      {n}
                      <span className="ml-2 text-[13px] text-faint">{pct(n, cur.lost.length)}</span>
                    </span>
                  </div>
                  <svg className="mt-2 block h-1.5 w-full overflow-hidden rounded-full bg-paper" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
                    <rect x="0" y="0" width={(n / maxLost) * 100} height="10" fill={CHART.QUIET} />
                  </svg>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-5 text-[15px] text-muted">No lost leads recorded in this period.</p>
          )}
        </section>
      </div>

      <QuoteStats q={quoteFigures} days={days} />

      <TeamTable rows={teamRows} days={days} target={settings.slaMinutes * 60_000} />

      {ads ? <AdTable rows={ads} days={days} canEdit={canEdit} /> : null}

      <div>
        <section className="panel" aria-labelledby="src-h">
          <PanelHead id="src-h" title="Where enquiries came from" aside={<span className="num text-[13px] text-faint">{sources.length} sources</span>} />
          {sources.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-[14px]">
                <thead>
                  <tr className="border-b border-line text-[13px] text-faint">
                    <th scope="col" className="px-5 py-2.5" style={{ fontWeight: 400 }}>Source</th>
                    <th scope="col" className="w-[34%] px-3 py-2.5" style={{ fontWeight: 400 }}>Enquiries</th>
                    <th scope="col" className="px-3 py-2.5 text-right" style={{ fontWeight: 400 }}>Booked</th>
                    <th scope="col" className="px-3 py-2.5 text-right" style={{ fontWeight: 400 }}>Rate</th>
                    <th scope="col" className="px-5 py-2.5 text-right" style={{ fontWeight: 400 }}>Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {sources.map(([s, v]) => (
                    <tr key={s} className="hover:bg-paper">
                      <th scope="row" className="px-5 py-3 text-ink" style={{ fontWeight: 400 }}>
                        {SOURCE_LABEL[s as LeadSource] ?? s}
                      </th>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          <span className="num w-8 text-ink">{v.total}</span>
                          <div className="flex-1">
                            <Meter pct={(v.total / maxSource) * 100} />
                          </div>
                        </div>
                      </td>
                      <td className="num px-3 py-3 text-right text-ink">{v.booked}</td>
                      <td className="num px-3 py-3 text-right text-muted">{pct(v.booked, v.total)}</td>
                      <td className="num px-5 py-3 text-right text-ink">{v.value ? money(v.value) : <span className="text-faint">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-5 py-5 text-[15px] text-muted">No enquiries in this period.</p>
          )}
        </section>
      </div>

      <p className="max-w-3xl text-[13px] leading-5 text-faint">
        A job counts as recovered only if it came from a missed call, or the customer replied after an automatic message and was then
        booked. Figures cover leads received in the period shown: the last {days} days including today, in your business time zone ({tz}).
        {compare ? ` Changes compare with the ${days} days before that.` : ""}
      </p>
    </div>
  );
}
