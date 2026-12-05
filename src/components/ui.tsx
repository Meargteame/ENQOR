import type { LeadStatus } from "@/lib/types";
import { STATUS_LABEL } from "@/lib/types";

/**
 * ENQOR mark: a Q drawn in halftone dots (the site's texture). The blue quarter is the callback
 * clock running. Dots take `currentColor`, so the mark follows the text colour (ink on light, white on dark).
 * Below 20px a chunkier 9x9 version is used so it stays readable in tabs and small UI.
 */
const MARK_FULL: Array<[number, number, number, number]> = [[9.74,3.49,0.45,0],[11.83,3.49,0.78,0],[13.91,3.49,0.78,0],[16.0,3.49,0.78,1],[18.09,3.49,0.78,1],[20.17,3.49,0.45,1],[7.66,5.57,0.45,0],[9.74,5.57,1.08,0],[11.83,5.57,1.08,0],[13.91,5.57,1.08,0],[16.0,5.57,1.08,1],[18.09,5.57,1.08,1],[20.17,5.57,1.08,1],[22.26,5.57,0.78,1],[24.34,5.57,0.45,1],[5.57,7.66,0.45,0],[7.66,7.66,1.08,0],[9.74,7.66,1.08,0],[20.17,7.66,1.08,1],[22.26,7.66,1.08,1],[24.34,7.66,0.78,1],[3.49,9.74,0.45,0],[5.57,9.74,1.08,0],[7.66,9.74,1.08,0],[22.26,9.74,1.08,1],[24.34,9.74,1.08,1],[26.43,9.74,0.45,1],[3.49,11.83,0.78,0],[5.57,11.83,1.08,0],[24.34,11.83,1.08,1],[26.43,11.83,0.78,1],[3.49,13.91,0.78,0],[5.57,13.91,1.08,0],[24.34,13.91,1.08,1],[26.43,13.91,0.78,1],[3.49,16.0,0.78,0],[5.57,16.0,1.08,0],[24.34,16.0,1.08,0],[26.43,16.0,0.78,0],[3.49,18.09,0.78,0],[5.57,18.09,1.08,0],[24.34,18.09,1.08,0],[26.43,18.09,0.78,0],[3.49,20.17,0.45,0],[5.57,20.17,1.08,0],[7.66,20.17,1.08,0],[24.34,20.17,1.08,0],[26.43,20.17,0.45,0],[5.57,22.26,0.78,0],[7.66,22.26,1.08,0],[9.74,22.26,1.08,0],[22.26,22.26,1.08,0],[24.34,22.26,0.78,0],[26.43,22.26,0.45,0],[5.57,24.34,0.45,0],[7.66,24.34,0.78,0],[9.74,24.34,1.08,0],[11.83,24.34,1.08,0],[13.91,24.34,1.08,0],[16.0,24.34,1.08,0],[18.09,24.34,1.08,0],[20.17,24.34,1.08,0],[22.26,24.34,0.78,0],[24.34,24.34,1.08,0],[26.43,24.34,0.78,0],[28.51,24.34,0.45,0],[9.74,26.43,0.45,0],[11.83,26.43,0.78,0],[13.91,26.43,0.78,0],[16.0,26.43,0.78,0],[18.09,26.43,0.78,0],[20.17,26.43,0.45,0],[22.26,26.43,0.45,0],[24.34,26.43,0.78,0],[26.43,26.43,1.08,0],[28.51,26.43,0.78,0],[30.6,26.43,0.45,0],[24.34,28.51,0.45,0],[26.43,28.51,0.78,0],[28.51,28.51,1.08,0],[30.6,28.51,0.78,0],[26.43,30.6,0.45,0],[28.51,30.6,0.78,0],[30.6,30.6,0.78,0]];
const MARK_SMALL: Array<[number, number, number, number]> = [[12.6,2.4,1.05,0],[16.0,2.4,1.05,1],[9.2,5.8,1.75,0],[12.6,5.8,1.75,0],[16.0,5.8,1.75,1],[19.4,5.8,1.75,1],[22.8,5.8,1.75,1],[5.8,9.2,1.75,0],[9.2,9.2,1.75,0],[22.8,9.2,1.75,1],[26.2,9.2,1.05,1],[2.4,12.6,1.05,0],[5.8,12.6,1.75,0],[26.2,12.6,1.75,1],[2.4,16.0,1.05,0],[5.8,16.0,1.75,0],[26.2,16.0,1.75,0],[5.8,19.4,1.75,0],[22.8,19.4,1.75,0],[26.2,19.4,1.75,0],[5.8,22.8,1.75,0],[9.2,22.8,1.75,0],[19.4,22.8,1.75,0],[22.8,22.8,1.75,0],[26.2,22.8,1.05,0],[9.2,26.2,1.05,0],[12.6,26.2,1.75,0],[16.0,26.2,1.75,0],[19.4,26.2,1.75,0],[22.8,26.2,1.05,0],[26.2,26.2,1.75,0],[29.6,26.2,1.05,0],[26.2,29.6,1.05,0],[29.6,29.6,1.75,0]];

export function Mark({ size = 28 }: { size?: number }) {
  const dots = size < 20 ? MARK_SMALL : MARK_FULL;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      {dots.map(([x, y, r, b], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill={b ? "#1450e6" : "currentColor"} />
      ))}
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <Mark />
      <span className="text-[15px] tracking-[0.18em] text-ink" style={{ fontWeight: 600 }}>
        ENQOR
      </span>
    </span>
  );
}

type Tone = "neutral" | "info" | "dusk" | "positive" | "negative" | "warning" | "quiet";

const TONE: Record<Tone, string> = {
  neutral: "bg-raised text-ink",
  info: "bg-mint text-data",
  dusk: "bg-dusk text-ink",
  positive: "bg-positive-bg text-positive",
  negative: "bg-negative-bg text-negative",
  warning: "bg-warning-bg text-warning",
  quiet: "bg-transparent text-faint ring-1 ring-inset ring-control",
};

export function Badge({ children, tone = "neutral", className = "" }: { children: React.ReactNode; tone?: Tone; className?: string }) {
  return (
    <span
      className={`inline-flex h-6 flex-none items-center rounded-full px-2.5 text-xs whitespace-nowrap ${TONE[tone]} ${className}`}
      style={{ fontWeight: 500 }}
    >
      {children}
    </span>
  );
}

const STATUS_TONE: Record<LeadStatus, Tone> = {
  new: "info",
  contacted: "neutral",
  qualified: "neutral",
  quote_sent: "dusk",
  booked: "positive",
  lost: "quiet",
};

export function StatusBadge({ status }: { status: LeadStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}

/** One container split by hairlines: label over value. */
export function StatStrip({ items }: { items: Array<{ label: string; value: React.ReactNode; hint?: React.ReactNode }> }) {
  return (
    <div className="panel grid grid-cols-2 lg:grid-cols-4">
      {items.map((s, i) => (
        <div
          key={s.label}
          className={`p-5 lg:p-6 ${i % 2 ? "border-l border-line" : ""} ${i >= 2 ? "border-t border-line lg:border-t-0" : ""} ${
            i % 4 && i % 2 === 0 ? "lg:border-l lg:border-line" : ""
          } ${i >= 4 ? "lg:border-t lg:border-line" : ""}`}
        >
          <div className="text-[13px] text-muted">{s.label}</div>
          <div className="num mt-2 text-[28px] leading-none tracking-[-0.02em] text-ink lg:text-[36px]" style={{ fontWeight: 400 }}>
            {s.value}
          </div>
          {s.hint ? <div className="mt-2.5 text-[13px] text-faint">{s.hint}</div> : null}
        </div>
      ))}
    </div>
  );
}

export type TileTone = "wait" | "late" | "new" | "money" | "calm" | "repeat";

/** Tinted number tiles with a halftone corner. The tint carries meaning, so pick the tone from the number's state. */
export function StatTiles({
  items,
}: {
  items: Array<{ label: string; value: React.ReactNode; hint?: React.ReactNode; tone: TileTone; icon?: React.ReactNode }>;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-3.5">
      {items.map((s) => (
        <div key={s.label} className={`tile tile-${s.tone}`}>
          <span aria-hidden="true" className="halftone-corner" />
          <div className="relative flex items-center gap-2 text-[13px] text-ink">
            {s.icon ? <span className="opacity-70">{s.icon}</span> : null}
            {s.label}
          </div>
          <div className="num relative mt-auto pt-5 text-[30px] leading-none tracking-[-0.02em] text-ink lg:text-[40px]" style={{ fontWeight: 500 }}>
            {s.value}
          </div>
          {s.hint ? <div className="relative mt-2 text-[13px] text-muted">{s.hint}</div> : null}
        </div>
      ))}
    </div>
  );
}

export function fmtDateTime(iso: string | null | undefined, tz: string) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function fmtDuration(ms: number | null | undefined) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.round(h / 24)} days`;
}

export function timeAgo(iso: string) {
  return fmtDuration(Date.now() - new Date(iso).getTime());
}

export function money(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
}

/** +15125550142 -> (512) 555-0142 for North American numbers; others unchanged. */
export function fmtPhone(e164: string | null | undefined) {
  if (!e164) return "";
  const m = e164.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

/* -------------------------------------------------------------------------- */
/* Shared app building blocks (see docs/DESIGN.md → App patterns)             */
/* -------------------------------------------------------------------------- */

/** Page header: title, one finding sentence, actions on the right. */
export function PageHeader({
  title,
  finding,
  actions,
  crumb,
}: {
  title: React.ReactNode;
  finding?: React.ReactNode;
  actions?: React.ReactNode;
  crumb?: React.ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        {crumb ? <div className="mb-2 text-[13px] text-faint">{crumb}</div> : null}
        <h1 className="page-title">{title}</h1>
        {finding ? <p className="mt-2 max-w-[70ch] text-[15px] text-muted">{finding}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Dashed empty state: one sentence, one optional action. */
export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-control px-6 py-10 text-center">
      <p className="text-[15px] text-ink" style={{ fontWeight: 500 }}>{title}</p>
      {children ? <p className="mx-auto mt-1.5 max-w-[52ch] text-[14px] text-muted">{children}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

/** Segmented control made of links (server-friendly): a soft track with a raised selected item. */
export function SegmentedLinks({ items, label }: { items: Array<{ href: string; label: React.ReactNode; active: boolean }>; label: string }) {
  return (
    <nav aria-label={label} className="inline-flex gap-0.5 rounded-full border border-line bg-paper p-[3px]">
      {items.map((it, i) => (
        <a
          key={i}
          href={it.href}
          aria-current={it.active ? "page" : undefined}
          className={`flex h-[30px] items-center rounded-full px-4 text-[13px] transition-colors ${
            it.active ? "bg-white text-ink ring-1 ring-line" : "text-muted hover:text-ink"
          }`}
          style={{ fontWeight: 500 }}
        >
          {it.label}
        </a>
      ))}
    </nav>
  );
}

/** Underline tabs made of links, with optional counts. */
export function UnderlineTabs({ items, label }: { items: Array<{ href: string; label: React.ReactNode; count?: number; active: boolean }>; label: string }) {
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-6">
        {items.map((t, i) => (
          <li key={i}>
            <a
              href={t.href}
              aria-current={t.active ? "page" : undefined}
              className={`-mb-px flex h-11 items-center gap-1.5 border-b-2 text-[14px] transition-colors ${
                t.active ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
              style={{ fontWeight: t.active ? 500 : 400 }}
            >
              {t.label}
              {t.count !== undefined ? <span className="num text-[13px] text-faint">{t.count}</span> : null}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Square-bar column chart in SVG. One highlighted bar in green, the rest in the quiet bar colour.
 * Values above each bar only where `showValues`. No gridlines, a single baseline.
 */
export function BarChart({
  data,
  height = 160,
  highlight,
  showValues = false,
  label,
}: {
  data: Array<{ label: string; value: number }>;
  height?: number;
  highlight?: number;
  showValues?: boolean;
  label: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const n = data.length || 1;
  const gap = n > 40 ? 1 : n > 20 ? 2 : 4;
  return (
    <figure className="m-0" aria-label={label}>
      <svg viewBox={`0 0 ${n * 20} ${height}`} preserveAspectRatio="none" className="block w-full" style={{ height }} role="img" aria-label={label}>
        {data.map((d, i) => {
          const h = d.value ? Math.max(2, (d.value / max) * (height - (showValues ? 18 : 2))) : 0;
          const on = highlight === i;
          return (
            <g key={i}>
              <title>{`${d.label}: ${d.value}`}</title>
              <rect x={i * 20 + gap / 2} y={height - h} width={20 - gap} height={h} rx={Math.min(3, (20 - gap) / 4)} fill={on ? "#1450e6" : "#d9d4c8"} />
            </g>
          );
        })}
        <line x1="0" x2={n * 20} y1={height - 0.5} y2={height - 0.5} stroke="#e5e7eb" vectorEffect="non-scaling-stroke" />
      </svg>
    </figure>
  );
}

/** Thin horizontal meter (square). tone: green | wait | late */
export function Meter({ pct, tone = "green" }: { pct: number; tone?: "green" | "wait" | "late" }) {
  const fill = tone === "late" ? "bg-negative" : tone === "wait" ? "bg-wait" : "bg-data";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper ring-1 ring-line ring-inset">
      <div className={`h-full ${fill}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}
