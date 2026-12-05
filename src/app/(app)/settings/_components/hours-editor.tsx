"use client";
import { useState } from "react";

type Win = [string, string];
type DayRow = { key: string; label: string; windows: Win[] };

/**
 * Weekly hours grid. Each day posts one hidden field `hours_<day>` in the format the
 * server already parses ("08:00-17:00, 18:00-20:00"; empty = closed).
 */
export function HoursEditor({ days }: { days: DayRow[] }) {
  const [rows, setRows] = useState(() => days.map((d) => ({ ...d, windows: d.windows.map((w) => [...w] as Win) })));

  const update = (i: number, windows: Win[]) => setRows((r) => r.map((row, j) => (j === i ? { ...row, windows } : row)));

  return (
    <div className="divide-y divide-line">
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
