/*
 * Report charts. SVG bars, square, one green data highlight, quiet grey-green for the rest,
 * a single baseline, no gridlines, values written next to the marks.
 * Text is HTML positioned over the SVG so it never stretches with the bars.
 */

const GREEN = "#1450e6";
const QUIET = "#d9d4c8";
const TODAY = "#a9bde8";

/** Rectangle path with only the two top corners rounded (rx/ry in user units, so it survives stretching). */
function topRounded(x: number, y: number, w: number, h: number, rx: number, ry: number) {
  const r = Math.min(ry, h);
  return `M${x},${y + h}V${y + r}A${rx},${r} 0 0 1 ${x + rx},${y}H${x + w - rx}A${rx},${r} 0 0 1 ${x + w},${y + r}V${y + h}Z`;
}

export type DayPoint = { key: string; label: string; total: number; booked: number };

/** One column per day (or week), booked part in green at the base, the current one marked. */
export function DailyChart({
  data,
  title,
  unit = "day",
  lastLabel = "Today",
}: {
  data: DayPoint[];
  title: string;
  unit?: "day" | "week";
  lastLabel?: string;
}) {
  const n = data.length || 1;
  const max = Math.max(1, ...data.map((d) => d.total));
  const gap = n > 60 ? 0.22 : n > 20 ? 0.18 : 0.28;
  const last = data.length - 1;
  const peak = data.reduce((best, d, i) => (d.total > (data[best]?.total ?? 0) ? i : best), 0);
  const labelAll = n <= 31;
  const H = 168;
  const total = data.reduce((s, d) => s + d.total, 0);
  // ~3px corner radius, expressed in the stretched viewBox units (about 720px wide, H tall).
  const rx = Math.min((1 - gap) / 2, (3 * n) / 720);
  const ry = (3 / H) * 100;

  return (
    <figure className="m-0">
      <div className="relative" style={{ height: H + 22 }}>
        <svg
          viewBox={`0 0 ${n} 100`}
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-0 block w-full"
          style={{ height: H }}
          role="img"
          aria-label={`${title}. ${total} enquiries over ${n} ${unit}s, most ${unit === "week" ? "in the week of" : "on"} ${data[peak]?.label ?? "—"} (${data[peak]?.total ?? 0}).`}
        >
          {data.map((d, i) => {
            const h = d.total ? Math.max(1.5, (d.total / max) * 100) : 0;
            const hb = d.total ? (d.booked / d.total) * h : 0;
            return (
              <g key={d.key}>
                <title>{`${d.label}: ${d.total} ${d.total === 1 ? "enquiry" : "enquiries"}, ${d.booked} booked`}</title>
                {h - hb > 0 ? <path d={topRounded(i + gap / 2, 100 - h, 1 - gap, h - hb, rx, ry)} fill={i === last ? TODAY : QUIET} /> : null}
                {hb > 0 ? (
                  hb >= h ? (
                    <path d={topRounded(i + gap / 2, 100 - hb, 1 - gap, hb, rx, ry)} fill={GREEN} />
                  ) : (
                    <rect x={i + gap / 2} y={100 - hb} width={1 - gap} height={hb} fill={GREEN} />
                  )
                ) : null}
              </g>
            );
          })}
        </svg>
        {data.map((d, i) =>
          d.total && (labelAll || i === peak || i === last) ? (
            <span
              key={d.key}
              aria-hidden="true"
              className="num absolute -translate-x-1/2 text-[12px] leading-none text-muted"
              style={{ left: `${((i + 0.5) / n) * 100}%`, bottom: (d.total / max) * H + 5 }}
            >
              {d.total}
            </span>
          ) : null,
        )}
      </div>
      <div className="h-px bg-control" />
      <div className="relative mt-2 h-4 text-[12px] text-faint" aria-hidden="true">
        <span className="absolute left-0">{data[0]?.label}</span>
        {n > 2 ? (
          <span className="absolute -translate-x-1/2" style={{ left: `${((Math.floor(n / 2) + 0.5) / n) * 100}%` }}>
            {data[Math.floor(n / 2)]?.label}
          </span>
        ) : null}
        <span className="absolute right-0 text-ink" style={{ fontWeight: 500 }}>{lastLabel}</span>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>{unit === "week" ? "Week of" : "Day"}</th>
            <th>Enquiries</th>
            <th>Booked</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.key}>
              <td>{d.label}</td>
              <td className="text-right">{d.total}</td>
              <td className="text-right">{d.booked}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export function Swatch({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
      <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} aria-hidden="true" />
      {children}
    </span>
  );
}

export const CHART = { GREEN, QUIET, TODAY, WAIT: "#ed9b54" };

/** Horizontal bar rows: label, square bar scaled to `max`, value and note on the right. */
export function BarRows({
  rows,
  max,
  title,
}: {
  rows: Array<{ label: React.ReactNode; value: number; note?: React.ReactNode; color?: string; key: string }>;
  max: number;
  title: string;
}) {
  const top = Math.max(1, max);
  return (
    <ul className="space-y-3" aria-label={title}>
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1.5 sm:grid-cols-[9.5rem_minmax(0,1fr)_5.5rem]">
          <span className="truncate text-[14px] text-ink">{r.label}</span>
          <span className="num text-right text-[14px] text-ink sm:order-last">
            {r.value}
            {r.note ? <span className="ml-1.5 text-[13px] text-faint">{r.note}</span> : null}
          </span>
          {r.value ? (
            <svg
              className="col-span-2 block h-3.5 w-full self-center sm:col-span-1"
              viewBox="0 0 100 10"
              preserveAspectRatio="none"
              role="img"
              aria-label={`${typeof r.label === "string" ? r.label : ""} ${r.value}`}
            >
              <rect x="0" y="0" width={(r.value / top) * 100} height="10" rx="1" ry="2.5" fill={r.color ?? QUIET} />
            </svg>
          ) : (
            <span className="hidden sm:block" aria-hidden="true" />
          )}
        </li>
      ))}
    </ul>
  );
}
