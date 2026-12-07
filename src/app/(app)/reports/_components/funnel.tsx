import { CHART } from "./charts";

type Stage = { key: string; label: string; value: number };

/** Same colours as each stage on the lead page journey (enquiry orange, people blue, quotes olive, booked green). */
const TILE: Record<string, string> = {
  enq: "bg-[#fbeedd] text-[#9a5b00]",
  reached: "bg-[#dbe6fb] text-[#1246cc]",
  quoted: "bg-[#ecf3d2] text-[#557200]",
  booked: "bg-positive-bg text-positive",
};
const PATH: Record<string, string> = {
  enq: "M2 9.5h3.2l1 1.8h3.6l1-1.8H14M2.6 9.5 4.3 3.6c.1-.4.5-.6.9-.6h5.6c.4 0 .8.2.9.6l1.7 5.9V12a1 1 0 0 1-1 1H3.6a1 1 0 0 1-1-1Z",
  reached: "M8 2.7a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2ZM2.8 13.8c.6-2.6 2.7-4.2 5.2-4.2s4.6 1.6 5.2 4.2",
  quoted: "M4 1.8h5.5L12.5 5v8.2a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1ZM9.3 1.8V5h3.2",
  booked: "m3.5 8.5 3 3 6-7",
};

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

/**
 * Enquiry → reached → quoted → booked as four columns. Each column's bar is its share of all
 * enquiries; the pill between two bars is the step-to-step rate. Only "booked" gets the accent.
 * The bars grow to fill the panel's height.
 */
export function Funnel({ stages }: { stages: Stage[] }) {
  const top = stages[0]?.value ?? 0;
  return (
    <ol className="grid flex-1 grid-cols-4 gap-2 sm:gap-3">
      {stages.map((s, i) => {
        const share = top ? s.value / top : 0;
        return (
          <li key={s.key} className="flex min-w-0 flex-col">
            <div className="flex items-center gap-2">
              <span aria-hidden className={`grid h-7 w-7 flex-none place-items-center rounded-full ${TILE[s.key]}`}>
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={PATH[s.key]} />
                </svg>
              </span>
              <span className="hidden min-w-0 truncate text-[13px] text-muted sm:block">{s.label}</span>
            </div>
            <span className="mt-1 block truncate text-[12px] text-muted sm:hidden">{s.label}</span>
            <div className="num mt-2 text-[28px] leading-none tracking-[-0.02em] text-ink sm:text-[34px]" style={{ fontWeight: 500 }}>
              {s.value}
            </div>
            <div className="num mt-1 text-[12px] text-faint">{i === 0 ? "all enquiries" : `${pct(s.value, top)} of all`}</div>
            <div className="relative mt-3 min-h-28 flex-1">
              <div className="absolute inset-0 overflow-hidden rounded-[12px] bg-paper" role="img" aria-label={`${s.label}: ${s.value} of ${top}`}>
                <span
                  className="absolute inset-x-0 bottom-0 rounded-[12px]"
                  style={{ height: `${Math.max(share * 100, s.value ? 6 : 0)}%`, background: s.key === "booked" ? CHART.GREEN : "#d9d4c8" }}
                />
              </div>
              {i > 0 ? (
                <span
                  className="num absolute top-3 left-[-4px] z-10 -translate-x-1/2 rounded-full bg-white px-1.5 text-[11px] leading-5 text-muted shadow-[0_0_0_1px_var(--color-line)] sm:left-[-6px] sm:px-2 sm:text-[12px]"
                  title={`${pct(s.value, stages[i - 1].value)} of the step before`}
                >
                  {pct(s.value, stages[i - 1].value)}
                </span>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
