import { SOURCE_LABEL, type Appointment, type Lead, type Quote } from "@/lib/types";
import { Badge, fmtDuration, money } from "@/components/ui";
import { quoteHigh, quoteLow } from "@/lib/workflows/rules";

type StopKey = "enquiry" | "reply" | "reached" | "quoted" | "visit" | "outcome";
type Stop = {
  key: StopKey;
  label: string;
  at: string | null;
  /** A visit booked for later: not done yet, but there's a date. */
  plannedAt?: string | null;
  sub?: string | null;
  lost?: boolean;
};

/** Each stop's colour matches its kind elsewhere in the app (quotes olive, visits teal, people blue). */
const TILE: Record<StopKey, string> = {
  enquiry: "bg-[#fbeedd] text-[#9a5b00]",
  reply: "bg-[#efe9fb] text-[#5b3cc4]",
  reached: "bg-[#dbe6fb] text-[#1246cc]",
  quoted: "bg-[#ecf3d2] text-[#557200]",
  visit: "bg-[#d9f1ef] text-[#0f6e66]",
  outcome: "bg-positive-bg text-positive",
};

function StopIcon({ k, lost, missed }: { k: StopKey; lost?: boolean; missed?: boolean }) {
  const p = { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (k === "enquiry")
    return missed ? (
      <svg {...p}><path d="M3.5 1.8h2.6l1.3 3.4-1.7 1.1a7.3 7.3 0 0 0 2.9 2.9l1.1-1.7 3.4 1.3v2.6a1.3 1.3 0 0 1-1.3 1.3A10.9 10.9 0 0 1 2.2 3.1 1.3 1.3 0 0 1 3.5 1.8ZM10.5 2l3.5 3.5M14 2l-3.5 3.5" /></svg>
    ) : (
      <svg {...p}><path d="M2 9.5h3.2l1 1.8h3.6l1-1.8H14M2.6 9.5 4.3 3.6c.1-.4.5-.6.9-.6h5.6c.4 0 .8.2.9.6l1.7 5.9V12a1 1 0 0 1-1 1H3.6a1 1 0 0 1-1-1Z" /></svg>
    );
  if (k === "reply") return <svg {...p}><path d="M9 1.8 3.5 9h4L7 14.2 12.5 7h-4Z" /></svg>;
  if (k === "reached") return <svg {...p}><circle cx="8" cy="5.3" r="2.6" /><path d="M2.8 13.8c.6-2.6 2.7-4.2 5.2-4.2s4.6 1.6 5.2 4.2" /></svg>;
  if (k === "quoted") return <svg {...p}><path d="M4 1.8h5.5L12.5 5v8.2a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1ZM9.3 1.8V5h3.2M8 7.2v4.6M9.4 8.1c-.3-.4-.8-.6-1.4-.6-.8 0-1.4.4-1.4 1 0 1.3 2.8.7 2.8 2 0 .6-.6 1-1.4 1-.6 0-1.1-.3-1.4-.7" /></svg>;
  if (k === "visit") return <svg {...p}><rect x="2" y="3" width="12" height="11" rx="1.6" /><path d="M2 6.5h12M5.2 1.8v2.4M10.8 1.8v2.4" /></svg>;
  return lost ? <svg {...p} strokeWidth={2}><path d="m4.5 4.5 7 7M11.5 4.5l-7 7" /></svg> : <svg {...p} strokeWidth={2}><path d="m3.5 8.5 3 3 6-7" /></svg>;
}

/**
 * The lead's path as stops: enquiry → first reply → reached → quoted → visit → booked (or lost),
 * each with how long after the enquiry it happened. Stops that were passed over show as skipped.
 */
export function Journey({
  lead,
  quotes,
  appts,
  reachedBy,
  lostAt,
  now,
  tz,
  children,
}: {
  lead: Lead;
  quotes: Quote[];
  appts: Appointment[];
  reachedBy: string | null;
  lostAt: string | null;
  now: Date;
  tz: string;
  /** The status control, under the stops. */
  children?: React.ReactNode;
}) {
  const t0 = new Date(lead.created_at).getTime();
  const sent = quotes.filter((q) => q.sent_at).sort((a, b) => a.sent_at!.localeCompare(b.sent_at!));
  const firstSent = sent[0];
  const won = quotes.find((q) => q.status === "accepted" && q.chosen_option != null);
  const lo = firstSent ? quoteLow(firstSent.options) : null;
  const hi = firstSent ? quoteHigh(firstSent.options) : null;
  const visit = appts.filter((a) => a.status !== "cancelled").sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const visitDone = visit && (visit.status === "completed" || visit.status === "no_show");
  const day = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(new Date(iso));
  const clock = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const lost = lead.status === "lost";
  const booked = lead.status === "booked";
  const missed = lead.source === "missed_call";

  const stops: Stop[] = [
    { key: "enquiry", label: missed ? "Missed call" : "Enquiry", at: lead.created_at, sub: missed ? null : SOURCE_LABEL[lead.source] },
    { key: "reply", label: "First reply", at: lead.first_response_at, sub: lead.first_response_at ? "Automatic" : null },
    { key: "reached", label: "Reached", at: lead.first_human_contact_at, sub: reachedBy },
    {
      key: "quoted",
      label: "Quoted",
      at: firstSent?.sent_at ?? lead.quote_sent_at,
      sub: lo != null ? (hi != null && hi !== lo ? `${money(lo)}–${money(hi)}` : money(lo)) : lead.quote_amount != null ? money(lead.quote_amount) : null,
    },
    {
      key: "visit",
      label: visit?.status === "no_show" ? "Visit: no one home" : "Visit",
      at: visitDone ? visit.starts_at : null,
      plannedAt: visit && !visitDone ? visit.starts_at : null,
      sub: visit ? day(visit.starts_at) : null,
    },
    lost
      ? { key: "outcome", label: "Lost", at: lostAt ?? lead.updated_at, sub: lead.lost_reason ? lead.lost_reason.replace(/_/g, " ") : null, lost: true }
      : {
          key: "outcome",
          label: "Booked",
          at: booked ? lead.booked_at ?? lead.updated_at : null,
          sub: booked ? money(lead.job_value ?? (won ? won.options[won.chosen_option!]?.amount : null) ?? lead.quote_amount) : null,
        },
  ];
  const lastDone = stops.reduce((n, s, i) => (s.at ? i : n), 0);
  const nextIdx = lost || booked ? -1 : stops.findIndex((s, i) => i > 0 && !s.at && !(s.key === "visit" && s.plannedAt));
  const closedAt = stops[5].at;
  const elapsed = (closedAt ? new Date(closedAt).getTime() : now.getTime()) - t0;

  const verdict = booked ? (
    <Badge tone="positive">Booked in {fmtDuration(elapsed)}</Badge>
  ) : lost ? (
    <Badge tone="quiet">Lost after {fmtDuration(elapsed)}</Badge>
  ) : missed && lead.first_human_contact_at ? (
    <Badge tone="positive">Missed call recovered</Badge>
  ) : (
    <Badge tone="neutral">Open {fmtDuration(elapsed)}</Badge>
  );

  return (
    <section aria-labelledby="journey-h" className="relative overflow-hidden rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
      <span className="halftone-corner" aria-hidden />
      <div className="relative flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-1">
        <h2 id="journey-h" className="h2">Journey</h2>
        {verdict}
      </div>
      <ol className="relative grid gap-0 px-5 pt-3 pb-5 sm:grid-cols-6 sm:px-3">
        {stops.map((s, i) => {
          const done = Boolean(s.at);
          const planned = !done && Boolean(s.plannedAt);
          const skipped = !done && !planned && i < lastDone;
          const isNext = i === nextIdx;
          const segDone = i < lastDone && Boolean(stops.slice(i + 1).find((x) => x.at));
          const time = s.at ? (i === 0 ? clock(s.at) : `+${fmtDuration(Math.max(0, new Date(s.at).getTime() - t0))}`) : null;
          return (
            <li key={s.key} className="relative flex min-w-0 gap-3 pb-3 last:pb-0 sm:flex-col sm:items-center sm:gap-0 sm:px-1 sm:pb-0 sm:text-center">
              {i < stops.length - 1 ? (
                <span
                  aria-hidden
                  className={`absolute top-8 bottom-0 left-[15px] w-[2px] sm:top-[15px] sm:bottom-auto sm:left-1/2 sm:h-[2px] sm:w-full ${
                    segDone ? "bg-ink/70" : "bg-[repeating-linear-gradient(180deg,var(--color-control)_0_4px,transparent_4px_8px)] sm:bg-[repeating-linear-gradient(90deg,var(--color-control)_0_4px,transparent_4px_8px)]"
                  }`}
                />
              ) : null}
              <span
                className={`relative z-10 grid h-8 w-8 flex-none place-items-center rounded-full ${
                  done
                    ? s.lost
                      ? "bg-negative-bg text-negative"
                      : TILE[s.key]
                    : planned
                      ? `${TILE[s.key]} shadow-[inset_0_0_0_1.5px_currentColor]`
                      : isNext
                        ? "bg-warning-bg text-warning shadow-[inset_0_0_0_2px_currentColor]"
                        : "bg-white text-faint shadow-[inset_0_0_0_1.5px_var(--color-control)]"
                }`}
              >
                {done || planned ? <StopIcon k={s.key} lost={s.lost} missed={missed} /> : isNext ? <span className="h-2 w-2 rounded-full bg-current motion-safe:animate-pulse" /> : <StopIcon k={s.key} />}
              </span>
              <span className="min-w-0 pt-0.5 sm:mt-2 sm:pt-0">
                <span className={`block text-[13px] leading-5 ${done || planned ? "text-ink" : isNext ? "text-warning" : "text-faint"}`} style={{ fontWeight: done || isNext || planned ? 500 : 400 }}>
                  {s.label}
                </span>
                <span className="num text-[12px] leading-4 text-faint sm:block" title={s.at ? clock(s.at) : undefined}>
                  {time ?? (planned ? "Planned" : skipped ? "Skipped" : isNext ? "Next" : "—")}
                </span>
                {s.sub && (done || planned) ? (
                  <span className="num text-[12px] leading-4 text-muted sm:block sm:truncate">
                    <span className="text-faint sm:hidden"> · </span>
                    {s.sub.charAt(0).toUpperCase() + s.sub.slice(1)}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
      {children ? <div className="relative border-t border-line px-5 py-4">{children}</div> : null}
    </section>
  );
}
