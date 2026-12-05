import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { resolveSettings } from "@/lib/settings";
import { SOURCE_LABEL, type Lead, type LeadSource } from "@/lib/types";
import { EmptyState, Meter, PageHeader, SegmentedLinks, fmtDuration, money } from "@/components/ui";
import { KpiStrip, type Kpi } from "./_components/kpi-strip";
import { BarRows, CHART, DailyChart, Swatch, type DayPoint } from "./_components/charts";
import { addDays, dayKey, shortDay, startOfDay } from "./_components/time";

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
>;
type MsgRow = { lead_id: string | null; direction: "inbound" | "outbound"; automated: boolean; created_at: string };
type CallRow = { missed: boolean; recovered_at: string | null; lead_id: string | null; created_at: string; first_callback_at: string | null };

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
    autoSent: msgsInWindow.filter((m) => m.direction === "outbound" && m.automated).length,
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
  const { org } = await requireMember();
  const tz = org.timezone || "UTC";
  const asked = Number((await searchParams).days);
  const days = RANGES.includes(asked) ? asked : 30;

  // The period is `days` calendar days ending today, in the business's time zone.
  const today = dayKey(Date.now(), tz);
  const firstDay = addDays(today, -(days - 1));
  const start = startOfDay(firstDay, tz);
  const prevStart = startOfDay(addDays(firstDay, -days), tz);
  const since = new Date(prevStart).toISOString();
  const db = adminDb();

  const [allLeads, allMsgs, allCalls] = await Promise.all([
    fetchAll<LeadRow>((a, b) =>
      db
        .from("leads")
        .select("id, source, status, lost_reason, created_at, first_response_at, first_human_contact_at, quote_sent_at, quote_amount, job_value")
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
      db.from("calls").select("missed, recovered_at, lead_id, created_at, first_callback_at").eq("org_id", org.id).gte("created_at", since).order("created_at").range(a, b),
    ),
  ]);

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

      <KpiStrip items={kpis} compareLabel={compare ? compareLabel : undefined} />

      {empty ? (
        <EmptyState title={`No enquiries in the last ${days} days.`}>
          Charts fill in as soon as calls, texts and form enquiries arrive. Try a longer range above.
        </EmptyState>
      ) : null}

      <div className="grid items-stretch gap-6 lg:grid-cols-3">
        <section className="panel flex flex-col lg:col-span-2" aria-labelledby="daily-h">
          <PanelHead
            id="daily-h"
            title="Enquiries per day"
            aside={
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <Swatch color={CHART.GREEN}>Booked</Swatch>
                <Swatch color={CHART.QUIET}>Not booked</Swatch>
              </span>
            }
          />
          <div className="flex-1 px-5 pt-4 pb-5">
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

      <div className="grid items-stretch gap-6 lg:grid-cols-2">
        <section className="panel" aria-labelledby="funnel-h">
          <PanelHead id="funnel-h" title="From enquiry to booked job" aside={<span className="text-[13px] text-faint">% of previous step</span>} />
          <div className="px-5 py-5">
            <ol className="space-y-5">
              {funnel.map((f, i) => {
                const prevStep = i ? funnel[i - 1].value : null;
                return (
                  <li key={f.key}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[14px] text-ink">
                        <span className="num mr-2 text-[12px] text-faint">0{i + 1}</span>
                        {f.label}
                      </span>
                      <span className="num text-[14px] text-ink">
                        {f.value}
                        <span className="ml-2 inline-block w-11 text-right text-[13px] text-faint">{prevStep === null ? "" : pct(f.value, prevStep)}</span>
                      </span>
                    </div>
                    <svg className="mt-2 block h-6 w-full" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label={`${f.label}: ${f.value}`}>
                      <rect x="0" y="0" width="100" height="10" rx="0.8" ry="1.7" fill="#f5f2ea" />
                      <rect x="0" y="0" width={cur.leads.length ? (f.value / cur.leads.length) * 100 : 0} height="10" rx="0.8" ry="1.7" fill={f.key === "booked" ? CHART.GREEN : CHART.QUIET} />
                    </svg>
                  </li>
                );
              })}
            </ol>
            <p className="mt-5 text-[13px] text-faint">
              Overall <span className="num text-ink">{pct(cur.booked.length, cur.leads.length)}</span> of enquiries were booked. Each step counts leads that reached it or a
              later one.
            </p>
          </div>
        </section>

        <section className="panel" aria-labelledby="speed-h">
          <PanelHead id="speed-h" title="Time until a person reached them" aside={<span className="text-[13px] text-faint">Leads</span>} />
          <div className="grid grid-cols-2 border-b border-line">
            <div className="px-5 py-4">
              <div className="text-[13px] text-muted">Median first automatic reply</div>
              <div className="num mt-1.5 text-[24px] leading-none tracking-[-0.02em] text-ink">{fmtDuration(cur.firstAuto)}</div>
            </div>
            <div className="border-l border-line px-5 py-4">
              <div className="text-[13px] text-muted">Median first person</div>
              <div className="num mt-1.5 text-[24px] leading-none tracking-[-0.02em] text-ink">{fmtDuration(cur.firstPerson)}</div>
            </div>
          </div>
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
              From the moment the enquiry arrived to the first call, text or email from a person. Your alert fires after {resolveSettings(org.settings).slaMinutes} business minutes without one.
            </p>
          </div>
        </section>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <section className="panel lg:col-span-2" aria-labelledby="src-h">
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

      <p className="max-w-3xl text-[13px] leading-5 text-faint">
        A job counts as recovered only if it came from a missed call, or the customer replied after an automatic message and was then
        booked. Figures cover leads received in the period shown: the last {days} days including today, in your business time zone ({tz}).
        {compare ? ` Changes compare with the ${days} days before that.` : ""}
      </p>
    </div>
  );
}

function PanelHead({ id, title, aside }: { id: string; title: string; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-4">
      <h2 id={id} className="h2">
        {title}
      </h2>
      {aside}
    </div>
  );
}

