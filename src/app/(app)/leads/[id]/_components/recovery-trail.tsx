import { Badge, fmtDuration, money } from "@/components/ui";

type Call = { created_at: string; missed: boolean; recovered_at: string | null; first_callback_at?: string | null; callback_attempts?: number | null };
type Msg = { direction: string; automated: boolean; channel: string; created_at: string };

type Step = { key: string; label: string; at: string | null; sub?: string };

/**
 * Missed call → texted back → called back → reached → booked, as a row of stops.
 * Each reached stop shows how long after the missed call it happened.
 */
export function RecoveryTrail({
  calls,
  messages,
  status,
  bookedAt,
  jobValue,
  tz,
}: {
  calls: Call[];
  messages: Msg[];
  status: string;
  bookedAt: string | null;
  jobValue: number | null;
  tz: string;
}) {
  const missed = calls.filter((c) => c.missed).sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (!missed.length) return null;
  const first = missed[0];
  const t0 = +new Date(first.created_at);
  const texted = messages.find((m) => m.direction === "outbound" && m.automated && m.channel === "sms" && m.created_at >= first.created_at);
  const calledBack = missed.map((c) => c.first_callback_at).filter(Boolean).sort()[0] ?? null;
  const tries = Math.max(0, ...missed.map((c) => c.callback_attempts ?? 0));
  const reached = missed.map((c) => c.recovered_at).filter(Boolean).sort()[0] ?? null;
  const booked = status === "booked" ? bookedAt : null;

  const steps: Step[] = [
    { key: "missed", label: missed.length > 1 ? `Missed ${missed.length} calls` : "Missed call", at: first.created_at },
    { key: "texted", label: "Texted back", at: texted?.created_at ?? null },
    { key: "called", label: "Called back", at: calledBack, sub: tries ? `${tries} ${tries === 1 ? "try" : "tries"}` : undefined },
    { key: "reached", label: "Reached", at: reached },
    { key: "booked", label: "Booked", at: booked, sub: booked && jobValue ? money(jobValue) : undefined },
  ];
  const nextIdx = status === "lost" ? -1 : steps.findIndex((s) => !s.at);
  const time = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));

  const verdict =
    status === "booked" ? (
      <Badge tone="positive">Recovered · booked</Badge>
    ) : reached ? (
      <Badge tone="positive">Recovered</Badge>
    ) : status === "lost" ? (
      <Badge tone="quiet">Lost</Badge>
    ) : (
      <Badge tone="warning">Not reached yet</Badge>
    );

  return (
    <section aria-labelledby="recovery-h" className="rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
        <h2 id="recovery-h" className="h2">
          Missed-call recovery
        </h2>
        {verdict}
      </div>
      <ol className="grid grid-cols-5 border-t border-line px-3 pt-5 pb-4">
        {steps.map((s, i) => {
          const done = Boolean(s.at);
          const isNext = i === nextIdx;
          const lineDone = done && Boolean(steps[i + 1]?.at);
          return (
            <li key={s.key} className="relative flex min-w-0 flex-col items-center px-1 text-center">
              {i < steps.length - 1 ? (
                <span aria-hidden className={`absolute top-[11px] left-1/2 h-[2px] w-full ${lineDone ? "bg-positive" : "bg-[repeating-linear-gradient(90deg,var(--color-control)_0_4px,transparent_4px_8px)]"}`} />
              ) : null}
              <span
                aria-hidden
                className={`relative z-10 grid h-6 w-6 place-items-center rounded-full ${
                  done
                    ? s.key === "missed"
                      ? "bg-negative text-white"
                      : "bg-positive text-white"
                    : isNext
                      ? "bg-warning-bg text-warning shadow-[inset_0_0_0_2px_currentColor]"
                      : "bg-white shadow-[inset_0_0_0_1.5px_var(--color-control)]"
                }`}
              >
                {done ? (
                  s.key === "missed" ? (
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="m4 4 8 8M12 4l-8 8" />
                    </svg>
                  ) : (
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m3.5 8.5 3 3 6-7" />
                    </svg>
                  )
                ) : isNext ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                ) : null}
              </span>
              <span className={`mt-2 text-[13px] ${done ? "text-ink" : isNext ? "text-warning" : "text-faint"}`} style={{ fontWeight: done || isNext ? 500 : 400 }}>
                {s.label}
              </span>
              <span className="num text-[12px] text-faint">
                {s.at ? (i === 0 ? time(s.at) : `+${fmtDuration(Math.max(0, +new Date(s.at) - t0))}`) : isNext ? "Next" : "—"}
              </span>
              {s.sub ? <span className="num text-[12px] text-muted">{s.sub}</span> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
