import type { BusinessState } from "@/lib/ops";
import { timeAgo } from "@/components/ui";

export const STATE: Record<BusinessState, { label: string; dot: string; text: string }> = {
  attention: { label: "Needs attention", dot: "bg-negative", text: "text-negative" },
  paused: { label: "Emergency stop on", dot: "bg-wait", text: "text-warning" },
  active: { label: "Active", dot: "bg-lime", text: "text-positive" },
  new: { label: "New", dot: "bg-action", text: "text-data" },
  quiet: { label: "Quiet", dot: "bg-control", text: "text-faint" },
};

export function StateLabel({ state }: { state: BusinessState }) {
  const s = STATE[state];
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap ${s.text}`}>
      <span className={`h-2 w-2 flex-none rounded-full ${s.dot}`} aria-hidden />
      {s.label}
    </span>
  );
}

export function Ago({ iso, empty = "Never" }: { iso: string | null | undefined; empty?: string }) {
  if (!iso) return <span className="text-faint">{empty}</span>;
  return (
    <time dateTime={iso} title={new Date(iso).toUTCString()}>
      {timeAgo(iso)} ago
    </time>
  );
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Card with a title row; content sits below a hairline. */
export function Section({ title, aside, children }: { title: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="panel min-w-0 overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] text-ink" style={{ fontWeight: 500 }}>{title}</h2>
        {aside ? <div className="text-[13px] text-faint">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function Quiet({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 px-5 py-5 text-[14px] text-muted">
      <span className="h-2 w-2 flex-none rounded-full bg-lime" aria-hidden />
      {children}
    </p>
  );
}

/** "sla_escalation" → "SLA escalation", "customer_message" → "Customer message". */
export const human = (kind: string) =>
  kind
    .replace(/[_.]/g, " ")
    .replace(/\b(sla|sms|api)\b/gi, (w) => w.toUpperCase())
    .replace(/^\w/, (c) => c.toUpperCase());
