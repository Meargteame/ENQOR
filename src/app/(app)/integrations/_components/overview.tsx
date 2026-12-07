import Link from "next/link";
import type { Connection, ConnectionState } from "@/lib/integrations/overview";
import { Mark } from "@/components/ui";

/** 7.4 overview: how leads reach ENQOR → ENQOR → where it sends things, each pipe coloured by its state. */

const TILE: Record<ConnectionState, string> = {
  on: "bg-[#fbe3ec] text-[#a12a5e]",
  demo: "bg-warning-bg text-warning",
  attention: "bg-negative-bg text-negative",
  off: "bg-raised text-faint",
  soon: "bg-raised text-faint",
};
const DOT: Record<ConnectionState, string> = {
  on: "bg-positive",
  demo: "bg-wait",
  attention: "bg-negative",
  off: "bg-control",
  soon: "bg-control",
};
const LINE: Record<ConnectionState, { stroke: string; dash?: string }> = {
  on: { stroke: "#d77aa1" },
  demo: { stroke: "#ed9b54", dash: "4 5" },
  attention: { stroke: "#c4232f" },
  off: { stroke: "#d6d1c6", dash: "2 6" },
  soon: { stroke: "#d6d1c6", dash: "2 6" },
};

const ICON: Record<Connection["id"], React.ReactNode> = {
  calls: <path d="M5.2 2.8h2.6l1.3 3.4-1.7 1.2a9 9 0 0 0 5.2 5.2l1.2-1.7 3.4 1.3v2.6a1.6 1.6 0 0 1-1.7 1.6A13.5 13.5 0 0 1 3.6 4.5a1.6 1.6 0 0 1 1.6-1.7Z" />,
  form: (
    <>
      <rect x="4" y="2.5" width="12" height="15" rx="2" />
      <path d="M7 7h6M7 10h6M7 13h3.5" />
    </>
  ),
  email_in: (
    <>
      <rect x="2.5" y="5" width="15" height="11" rx="2" />
      <path d="m3 6 7 5 7-5" />
      <path d="M10 1.5v3M8.5 3.2 10 4.7l1.5-1.5" />
    </>
  ),
  api: (
    <>
      <circle cx="6.5" cy="13.5" r="3.8" />
      <path d="m9.2 10.8 7.3-7.3M13.6 6.4l2 2M15.6 4.4l1.6 1.6" />
    </>
  ),
  texts_out: <path d="M3 5.5A2.5 2.5 0 0 1 5.5 3h9A2.5 2.5 0 0 1 17 5.5v6a2.5 2.5 0 0 1-2.5 2.5H9l-4 3.2V14h0a2.5 2.5 0 0 1-2-2.5Z" />,
  email_out: (
    <>
      <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
      <path d="m3 5.5 7 5 7-5" />
    </>
  ),
  webhooks: (
    <>
      <circle cx="4.5" cy="10" r="2.5" />
      <path d="M7 10h6.5M11 6.5 14.5 10 11 13.5M17 4v12" />
    </>
  ),
  crm: (
    <>
      <rect x="2.5" y="4" width="15" height="12" rx="2" />
      <circle cx="7.5" cy="9" r="1.8" />
      <path d="M4.8 13.2a2.8 2.8 0 0 1 5.4 0M12 8h3M12 11h3" />
    </>
  ),
};

export function ConnTile({ c, size = 36 }: { c: Connection; size?: number }) {
  return (
    <span className={`grid flex-none place-items-center rounded-[10px] ${TILE[c.state]}`} style={{ width: size, height: size }} aria-hidden>
      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        {ICON[c.id]}
      </svg>
    </span>
  );
}

function StatusLine({ c }: { c: Connection }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
      <span className={`h-1.5 w-1.5 flex-none rounded-full ${DOT[c.state]}`} aria-hidden />
      <span className="min-w-0 truncate">{c.status}</span>
    </span>
  );
}

function Figure({ c }: { c: Connection }) {
  if (!c.figure) return null;
  return (
    <span className="flex-none text-right">
      <span className="num block text-[20px] leading-6 text-ink" style={{ fontWeight: 500 }}>{c.figure.value}</span>
      <span className="block text-[12px] text-faint">{c.figure.label}</span>
    </span>
  );
}

function RowShell({ c, className, children }: { c: Connection; className: string; children: React.ReactNode }) {
  if (!c.href) return <div className={className}>{children}</div>;
  return (
    <Link href={c.href} className={`${className} transition-colors hover:bg-[#faf8f3]`} aria-label={`${c.name}: ${c.status}`}>
      {children}
    </Link>
  );
}

const LANES = [
  { lane: "in" as const, title: "How leads reach you" },
  { lane: "out" as const, title: "Where ENQOR sends things" },
];

// ---- B: flow, in → ENQOR → out ------------------------------------------------------------------

const CARD_H = 92;
const GAP = 12;

function FlowCard({ c }: { c: Connection }) {
  return (
    <RowShell c={c} className="flex items-center gap-3 rounded-[16px] bg-surface px-4 shadow-[0_0_0_1px_var(--color-line)]">
      <ConnTile c={c} size={34} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] text-ink" style={{ fontWeight: 500 }}>{c.name}</span>
        <StatusLine c={c} />
      </span>
      {c.state === "soon" ? <span className="text-[12px] text-faint">Next</span> : <Figure c={c} />}
    </RowShell>
  );
}

function Pipes({ items }: { items: Connection[] }) {
  const ins = items.filter((c) => c.lane === "in");
  const outs = items.filter((c) => c.lane === "out");
  const rows = Math.max(ins.length, outs.length);
  const H = rows * CARD_H + (rows - 1) * GAP;
  const W = 120;
  const cy = H / 2;
  const y = (i: number) => i * (CARD_H + GAP) + CARD_H / 2;
  const curve = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1} C${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`;
  return (
    <div className="relative hidden lg:block" style={{ height: H }}>
      <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
        {ins.map((c, i) => (
          <path key={c.id} d={curve(0, y(i), W / 2 - 22, cy)} fill="none" strokeWidth="1.6" stroke={LINE[c.state].stroke} strokeDasharray={LINE[c.state].dash} vectorEffect="non-scaling-stroke" />
        ))}
        {outs.map((c, i) => (
          <path key={c.id} d={curve(W / 2 + 22, cy, W, y(i))} fill="none" strokeWidth="1.6" stroke={LINE[c.state].stroke} strokeDasharray={LINE[c.state].dash} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <span className="absolute top-1/2 left-1/2 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-surface shadow-[0_0_0_1px_var(--color-line)]">
        <Mark size={26} />
      </span>
    </div>
  );
}

export function OverviewFlow({ items }: { items: Connection[] }) {
  return (
    <div>
      <div className="hidden grid-cols-[minmax(0,1fr)_120px_minmax(0,1fr)] gap-x-0 pb-3 lg:grid">
        <h2 className="text-[15px] text-ink" style={{ fontWeight: 500 }}>{LANES[0].title}</h2>
        <span />
        <h2 className="text-[15px] text-ink" style={{ fontWeight: 500 }}>{LANES[1].title}</h2>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_120px_minmax(0,1fr)] lg:gap-0">
        {LANES.map(({ lane, title }, i) => (
          <div key={lane} className={`min-w-0 ${i === 1 ? "lg:col-start-3 lg:row-start-1" : "lg:col-start-1 lg:row-start-1"}`}>
            <h2 className="mb-3 text-[15px] text-ink lg:hidden" style={{ fontWeight: 500 }}>{title}</h2>
            <div className="grid grid-cols-1 gap-3" style={{ gridAutoRows: CARD_H }}>
              {items.filter((c) => c.lane === lane).map((c) => <FlowCard key={c.id} c={c} />)}
            </div>
          </div>
        ))}
        <div className="lg:col-start-2 lg:row-start-1">
          <Pipes items={items} />
        </div>
      </div>
    </div>
  );
}
