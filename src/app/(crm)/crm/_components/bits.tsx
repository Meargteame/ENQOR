import Link from "next/link";
import { Badge } from "@/components/ui";
import { ACTIVITY_LABEL, STAGE_LABEL, dueState, type Activity, type Company, type Stage, whatsappUrl } from "@/lib/sales/model";

const STAGE_TONE: Record<Stage, Parameters<typeof Badge>[0]["tone"]> = {
  prospect: "neutral",
  emailed: "info",
  followed_up: "info",
  replied: "warning",
  call_booked: "dusk",
  pilot: "positive",
  paying: "positive",
  lost: "quiet",
};
export function StageBadge({ stage }: { stage: Stage }) {
  return <Badge tone={STAGE_TONE[stage]}>{STAGE_LABEL[stage]}</Badge>;
}

/** "2026-12-23" → "Dec 23" (dates are plain calendar days, never shifted by timezone). */
export function fmtDay(d: string | null | undefined, withYear = false) {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T12:00:00Z`));
}
export function fmtWhen(iso: string, tz: string) {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz }).format(new Date(iso));
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
}
export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  return (
    <span className="grid flex-none place-items-center rounded-full bg-mint text-data" style={{ width: size, height: size, fontSize: size * 0.36, fontWeight: 600 }} aria-hidden>
      {initials(name)}
    </span>
  );
}

export function NextStep({ c, today }: { c: Pick<Company, "stage" | "next_date">; today: string }) {
  const d = dueState(c, today);
  if (!d) return <span className="text-faint">—</span>;
  if (d === "late") return <span className="text-negative" style={{ fontWeight: 500 }}>Late · {fmtDay(c.next_date)}</span>;
  if (d === "today") return <span className="text-warning" style={{ fontWeight: 500 }}>Today</span>;
  return <span className="text-muted">{fmtDay(c.next_date)}</span>;
}

/** A company line for lists (Today, Dashboard). */
export function CompanyLine({ c, today, extra }: { c: Company; today: string; extra?: React.ReactNode }) {
  return (
    <li className="border-t border-line first:border-t-0">
      <Link href={`/crm/companies/${c.id}`} className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[#faf8f3]">
        <Avatar name={c.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] text-ink" style={{ fontWeight: 500 }}>{c.name}</span>
          <span className="block truncate text-[13px] text-faint">
            {[c.owner_name, [c.city, c.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || "No details yet"}
          </span>
        </span>
        {extra}
        <span className="hidden sm:inline"><StageBadge stage={c.stage} /></span>
        <span className="w-[92px] text-right text-[13px]"><NextStep c={c} today={today} /></span>
      </Link>
    </li>
  );
}

const ACT_ICON: Record<string, string> = { email: "✉", followup: "↩", reply: "💬", call: "📞", meeting: "🎥", note: "✎", stage: "→", setup: "✓", result: "★" };
export function ActivityItem({ a, tz, company }: { a: Activity; tz: string; company?: Pick<Company, "id" | "name"> }) {
  return (
    <li className="flex gap-3 py-2.5">
      <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-paper text-[12px] text-muted" aria-hidden>{ACT_ICON[a.type] ?? "•"}</span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] text-ink">
          <span style={{ fontWeight: 500 }}>{ACTIVITY_LABEL[a.type] ?? a.type}</span>
          {company ? (
            <>
              {" · "}
              <Link href={`/crm/companies/${company.id}`} className="link">{company.name}</Link>
            </>
          ) : null}
        </div>
        {a.body ? <div className="text-[14px] whitespace-pre-wrap text-muted">{a.body}</div> : null}
        <div className="text-[12px] text-faint">{fmtWhen(a.at, tz)}</div>
      </div>
    </li>
  );
}

export function Panel({ title, aside, children, className = "" }: { title: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel overflow-hidden ${className}`}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="h2">{title}</h2>
        {aside ? <div className="text-[13px] text-faint">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function FormNote({ state }: { state: { ok?: boolean; text?: string } }) {
  if (!state.text) return null;
  return (
    <span role="status" className={`text-[13px] ${state.ok ? "text-positive" : "text-negative"}`} style={{ fontWeight: 500 }}>
      {state.text}
    </span>
  );
}

/** Phone shown as a WhatsApp link, with a small call link beside it. */
export function PhoneLinks({ phone }: { phone: string }) {
  const wa = whatsappUrl(phone);
  return (
    <span className="inline-flex items-center gap-2">
      {wa ? <a className="link" href={wa} target="_blank" rel="noopener noreferrer" title="Open in WhatsApp">{phone} · WhatsApp ↗</a> : <span>{phone}</span>}
      <a className="text-[12px] text-faint hover:text-ink" href={`tel:${phone.replace(/[^\d+]/g, "")}`}>Call</a>
    </span>
  );
}
