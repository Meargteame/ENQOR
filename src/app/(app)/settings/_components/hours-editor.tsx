"use client";
import { useState } from "react";

type Win = [string, string];
type DayRow = { key: string; label: string; windows: Win[] };

/**
 * Weekly hours grid. Each day posts one hidden field `hours_<day>` in the format the
 * server already parses ("08:00-17:00, 18:00-20:00"; empty = closed).
 */
export function HoursEditor({
  days,
  quiet,
  now,
}: {
  days: DayRow[];
  /** Saved quiet hours ("20:00" → "08:00"), drawn as a hatched band. */
  quiet: { start: string; end: string };
  /** Day and minute of day in the business's time zone, for the "now" marker. */
  now: { day: string; minutes: number };
}) {
  const [rows, setRows] = useState(() => days.map((d) => ({ ...d, windows: d.windows.map((w) => [...w] as Win) })));

  const update = (i: number, windows: Win[]) => setRows((r) => r.map((row, j) => (j === i ? { ...row, windows } : row)));

  return (
    <div className="divide-y divide-line">
      <WeekChart rows={rows} quiet={quiet} now={now} />
      {rows.map((row, i) => {
        const open = row.windows.length > 0;
        const value = row.windows
          .filter(([a, b]) => a && b)
          .map(([a, b]) => `${a}-${b}`)
          .join(", ");
        return (
          <div key={row.key} className="grid gap-3 px-5 py-3.5 sm:grid-cols-[120px_150px_minmax(0,1fr)] sm:items-center">
            <input type="hidden" name={`hours_${row.key}`} value={value} />
            <div className="text-[14px] text-ink" style={{ fontWeight: 500 }}>{row.label}</div>
            <div className="inline-flex w-max gap-0.5 rounded-[10px] border border-line bg-paper p-[3px]" role="group" aria-label={`${row.label} open or closed`}>
              {(["Open", "Closed"] as const).map((l) => {
                const on = l === "Open" ? open : !open;
                return (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={on}
                    onClick={() => update(i, l === "Open" ? (open ? row.windows : [["08:00", "17:00"]]) : [])}
                    className={`h-[26px] rounded-[7px] px-3 text-[13px] transition-colors disabled:cursor-not-allowed ${
                      on ? "bg-ink text-white" : "text-muted hover:bg-white hover:text-ink"
                    }`}
                    style={{ fontWeight: 500 }}
                  >
                    {l}
                  </button>
                );
              })}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
              {open ? (
                <>
                  {row.windows.map(([a, b], wi) => (
                    <div key={wi} className="flex items-center gap-1.5">
                      <input
                        type="time"
                        aria-label={`${row.label} shift ${wi + 1} opens`}
                        value={a}
                        required
                        onChange={(e) => update(i, row.windows.map((w, k) => (k === wi ? [e.target.value, w[1]] : w)))}
                        className="input num h-8 w-[132px] px-2.5 text-[14px]"
                      />
                      <span className="text-faint" aria-hidden>–</span>
                      <input
                        type="time"
                        aria-label={`${row.label} shift ${wi + 1} closes`}
                        value={b}
                        required
                        onChange={(e) => update(i, row.windows.map((w, k) => (k === wi ? [w[0], e.target.value] : w)))}
                        className="input num h-8 w-[132px] px-2.5 text-[14px]"
                      />
                      {row.windows.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => update(i, row.windows.filter((_, k) => k !== wi))}
                          className="flex h-8 w-8 items-center justify-center rounded-[8px] text-faint hover:bg-paper hover:text-ink"
                          aria-label={`Remove ${row.label} shift ${wi + 1}`}
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                  ))}
                  {row.windows.length < 3 ? (
                    <button
                      type="button"
                      onClick={() => update(i, [...row.windows, ["", ""]])}
                      className="h-8 text-[13px] text-muted underline decoration-control underline-offset-4 hover:text-ink hover:decoration-ink"
                    >
                      Add shift
                    </button>
                  ) : null}
                </>
              ) : (
                <span className="text-[14px] text-faint">Closed all day</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const DAY_MIN = 24 * 60;
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const clock = (t: string) => {
  const m = toMin(t);
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
};
/** [from, to] minutes; an overnight span becomes two pieces. */
const spans = (a: string, b: string): Array<[number, number]> => {
  const x = toMin(a);
  const y = toMin(b) || DAY_MIN;
  return y > x ? [[x, y]] : [[x, DAY_MIN], [0, y]];
};
const pos = (from: number, to: number) => ({ left: `${(from / DAY_MIN) * 100}%`, width: `${((to - from) / DAY_MIN) * 100}%` });
const HATCH = "repeating-linear-gradient(135deg, rgb(91 60 196 / 0.28) 0 2px, transparent 2px 6px)";

/**
 * The week at a glance, redrawn as the hours below change: one 24-hour track per day with the
 * open shifts filled in, quiet hours hatched (follow-ups wait) and a marker at the current time.
 */
function WeekChart({ rows, quiet, now }: { rows: DayRow[]; quiet: { start: string; end: string }; now: { day: string; minutes: number } }) {
  const valid = (w: Win) => w[0] && w[1] && toMin(w[1]) > toMin(w[0]);
  const total = rows.reduce((n, r) => n + r.windows.filter(valid).reduce((m, [a, b]) => m + toMin(b) - toMin(a), 0), 0);
  const today = rows.find((r) => r.key === now.day);
  const openNow = !!today?.windows.some((w) => valid(w) && now.minutes >= toMin(w[0]) && now.minutes < toMin(w[1]));
  const quietSpans = quiet.start && quiet.end && quiet.start !== quiet.end ? spans(quiet.start, quiet.end) : [];
  const hours = Math.round((total / 60) * 10) / 10;

  return (
    <div className="relative overflow-hidden rounded-t-[11px] px-5 pt-5 pb-4">
      <span className="halftone-corner" aria-hidden />
      <div className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex items-center gap-3">
          <span className="num text-[28px] leading-none tracking-[-0.02em] text-ink" style={{ fontWeight: 500 }}>{hours} h</span>
          <span className="text-[13px] text-muted">open a week</span>
          <span
            className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12px] ${openNow ? "bg-[#d9f1ef] text-[#0f6e66]" : "bg-paper text-muted"}`}
            style={{ fontWeight: 500 }}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${openNow ? "bg-[#0f6e66]" : "bg-faint"}`} aria-hidden />
            {openNow ? "Open now" : "Closed now"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-full bg-[#4fb3a7]" aria-hidden />Open</span>
          {quietSpans.length ? (
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-full bg-[#efe9fb]" style={{ backgroundImage: HATCH }} aria-hidden />
              Quiet hours, follow-ups wait
            </span>
          ) : null}
          <span className="flex items-center gap-1.5"><span className="h-3 w-[2px] rounded-full bg-ink" aria-hidden />Now</span>
        </div>
      </div>

      <div className="relative mt-4 grid grid-cols-[34px_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
        {rows.map((r) => {
          const shifts = r.windows.filter(valid);
          const label = shifts.length ? shifts.map(([a, b]) => `${clock(a)} – ${clock(b)}`).join(", ") : "Closed";
          return (
            <div key={r.key} className="contents">
              <span className={`text-[12px] ${r.key === now.day ? "text-ink" : "text-muted"}`} style={{ fontWeight: r.key === now.day ? 500 : 400 }}>
                {r.label.slice(0, 3)}
              </span>
              <div className="relative h-5 rounded-full bg-paper" role="img" aria-label={`${r.label}: ${label}`} title={`${r.label}: ${label}`}>
                {quietSpans.map(([a, b], k) => (
                  <span key={`q${k}`} className="absolute inset-y-0 rounded-full bg-[#efe9fb]" style={{ ...pos(a, b), backgroundImage: HATCH }} />
                ))}
                {shifts.map(([a, b], k) => (
                  <span key={k} className="absolute inset-y-0 rounded-full bg-[#4fb3a7] shadow-[0_0_0_2px_#fff]" style={pos(toMin(a), toMin(b))} />
                ))}
                {r.key === now.day ? (
                  <span className="absolute -top-1 -bottom-1 w-[2px] -translate-x-1/2 rounded-full bg-ink" style={{ left: `${(now.minutes / DAY_MIN) * 100}%` }} aria-hidden />
                ) : null}
              </div>
            </div>
          );
        })}
        <span />
        <div className="num relative h-4 text-[11px] text-faint" aria-hidden>
          {["12 AM", "6 AM", "12 PM", "6 PM", "12 AM"].map((t, k) => (
            <span key={k} className={`absolute top-0 whitespace-nowrap ${k === 0 ? "" : k === 4 ? "-translate-x-full" : "-translate-x-1/2"}`} style={{ left: `${k * 25}%` }}>
              {t}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
