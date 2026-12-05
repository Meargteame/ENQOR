import type { Lead, LeadSource, ServiceType } from "@/lib/types";
import { fmtPhone } from "@/components/ui";

/** A lead nobody on the team has reached yet. */
export const isWaiting = (l: Lead) =>
  l.status === "new" && !l.handed_off_at && !l.first_human_contact_at;

export const leadName = (l: Pick<Lead, "name" | "phone" | "email">) =>
  l.name || fmtPhone(l.phone) || l.email || "Unknown caller";

/** Response target in ms: urgent jobs get 10 minutes, everything else the org's SLA. */
export const targetMs = (l: Pick<Lead, "urgency">, slaMinutes: number) =>
  l.urgency === "emergency" ? 10 * 60_000 : slaMinutes * 60_000;

export const ageMs = (iso: string, now: number) =>
  now - new Date(iso).getTime();

/** Builds /leads URLs that keep the current view, filter and search unless overridden. */
export type LeadsParams = {
  view?: string;
  status?: string;
  q?: string;
  add?: string;
  /** "mine" | "none" (unassigned); absent = everyone. */
  who?: string;
};
export function leadsHref(
  current: LeadsParams,
  patch: Partial<Record<keyof LeadsParams, string | undefined>> = {},
  hash?: string,
) {
  const merged: LeadsParams = { ...current, ...patch };
  const p = new URLSearchParams();
  if (merged.view === "board") p.set("view", "board");
  if (merged.status) p.set("status", merged.status);
  if (merged.who) p.set("who", merged.who);
  if (merged.q) p.set("q", merged.q);
  if (merged.add) p.set("add", merged.add);
  const qs = p.toString();
  return `/leads${qs ? `?${qs}` : ""}${hash ? `#${hash}` : ""}`;
}

/** Small 14px line icon per lead source. */
export function SourceIcon({
  source,
  className = "",
}: {
  source: LeadSource;
  className?: string;
}) {
  const common = {
    width: 14,
    height: 14,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.4,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: `flex-none ${className}`,
  };
  switch (source) {
    case "missed_call":
      return (
        <svg {...common}>
          <path d="M3 2.5h2.5l1.2 3-1.6 1a7 7 0 0 0 4.4 4.4l1-1.6 3 1.2V13a1 1 0 0 1-1 1A11.5 11.5 0 0 1 2 3.5a1 1 0 0 1 1-1Z" />
          <path d="M10.5 2.5l3 3M13.5 2.5l-3 3" />
        </svg>
      );
    case "sms":
      return (
        <svg {...common}>
          <path d="M2.5 4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1V10a1 1 0 0 1-1 1h-5l-3 2.5V11h-1a1 1 0 0 1-1-1Z" />
        </svg>
      );
    case "email":
      return (
        <svg {...common}>
          <rect x="2" y="3.5" width="12" height="9" rx="2" />
          <path d="M2.5 4l5.5 4.5L13.5 4" />
        </svg>
      );
    case "web_form":
      return (
        <svg {...common}>
          <rect x="2" y="2.5" width="12" height="11" rx="2" />
          <path d="M4.5 6h7M4.5 8.5h7M4.5 11h4" />
        </svg>
      );
    case "manual":
      return (
        <svg {...common}>
          <path d="M10.5 2.5l3 3-7.5 7.5H3v-3Z" />
        </svg>
      );
    case "gbp":
      return (
        <svg {...common}>
          <path d="M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14Z" />
          <circle cx="8" cy="6.5" r="1.6" />
        </svg>
      );
    case "facebook":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.5" />
          <path d="M9.5 5.5H8.6c-.6 0-1.1.5-1.1 1.1V13.5M6 8.5h3.5" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.5" />
          <path d="M8 5.5v3M8 10.5v.01" />
        </svg>
      );
  }
}

/** Two-letter initials for a lead, or "?" when we only have a number. */
export function initials(l: Pick<Lead, "name">) {
  const words = (l.name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length || /^unknown caller$/i.test(l.name ?? "")) return "?";
  return words
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** Round initials with a small badge showing where the lead came from. */
export function LeadAvatar({
  lead,
  size = 36,
  badge = true,
}: {
  lead: Pick<Lead, "name" | "source">;
  size?: number;
  badge?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className="relative grid flex-none place-items-center rounded-full bg-[#dbe6fb] text-data"
      style={{
        width: size,
        height: size,
        fontWeight: 600,
        fontSize: size < 32 ? 10.5 : 12,
      }}
    >
      {initials(lead)}
      {badge ? (
        <span className="absolute -right-[3px] -bottom-[3px] grid h-[18px] w-[18px] place-items-center rounded-full bg-surface text-ink shadow-[0_0_0_1px_var(--color-line)]">
          <SourceIcon source={lead.source} className="h-[10px] w-[10px]" />
        </span>
      ) : null}
    </span>
  );
}

/**
 * Wait ring: fills orange as the response target runs out, turns fully red once it's missed.
 * `pct` is time waited as a share of the target.
 */
export function WaitRing({
  pct,
  late,
  size = 44,
  stroke = 5,
}: {
  pct: number;
  late: boolean;
  size?: number;
  stroke?: number;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const len = (c * Math.min(Math.max(pct, 3), 100)) / 100;
  const h = size / 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="flex-none"
    >
      <circle
        cx={h}
        cy={h}
        r={r}
        fill="none"
        stroke="#efebe3"
        strokeWidth={stroke}
      />
      <circle
        cx={h}
        cy={h}
        r={r}
        fill="none"
        stroke={late ? "var(--color-negative)" : "var(--color-wait)"}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${len} ${c}`}
        transform={`rotate(-90 ${h} ${h})`}
      />
    </svg>
  );
}

/** Small line icon per job type: snowflake for no heat, flame for no cooling, wrench for repairs. */
export function ServiceIcon({
  type,
  className = "",
}: {
  type: ServiceType;
  className?: string;
}) {
  const common = {
    width: 14,
    height: 14,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: `flex-none ${className}`,
  };
  switch (type) {
    case "no_heat":
      return (
        <svg {...common}>
          <path d="M8 1.5v13M2.4 4.8l11.2 6.4M2.4 11.2l11.2-6.4M6 2.8 8 4.5l2-1.7M6 13.2l2-1.7 2 1.7" />
        </svg>
      );
    case "no_cool":
      return (
        <svg {...common}>
          <path d="M8 14c2.5 0 4-1.7 4-4 0-3-3-4-3-7-2 1-5 3.5-5 7 0 2.3 1.5 4 4 4Z" />
        </svg>
      );
    case "repair":
      return (
        <svg {...common}>
          <path d="M10.5 2a3.5 3.5 0 0 0-3.3 4.6L2.5 11.3a1.4 1.4 0 0 0 2 2l4.7-4.7A3.5 3.5 0 0 0 14 5.5l-2 2-2-.5-.5-2 2-2a3.5 3.5 0 0 0-1-.1Z" />
        </svg>
      );
    case "replacement":
      return (
        <svg {...common}>
          <rect x="2.5" y="3" width="11" height="10" rx="2" />
          <path d="M5 6h6M5 8.5h6M5 11h3" />
        </svg>
      );
    case "maintenance":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="2" />
          <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="4" cy="8" r=".8" />
          <circle cx="8" cy="8" r=".8" />
          <circle cx="12" cy="8" r=".8" />
        </svg>
      );
  }
}

/** A teammate, as shown on leads. */
export type Person = { id: string; name: string; initials: string };
export type People = Record<string, Person>;

export function toPeople(members: Array<{ user_id: string; full_name: string | null; email: string | null }>): People {
  const out: People = {};
  for (const m of members) {
    const name = m.full_name?.trim() || m.email || "Teammate";
    const words = (m.full_name ?? "").trim().split(/\s+/).filter(Boolean);
    const initials = (words.length ? words.slice(0, 2).map((w) => w[0]) : [(m.email ?? "?")[0]]).join("").toUpperCase();
    out[m.user_id] = { id: m.user_id, name, initials };
  }
  return out;
}

/** Small round initials of the teammate who owns a lead. Dashed empty circle when nobody does. */
export function AssigneeAvatar({ person, size = 22, showEmpty = false }: { person: Person | null | undefined; size?: number; showEmpty?: boolean }) {
  if (!person) {
    return showEmpty ? (
      <span
        title="Unassigned"
        className="inline-block flex-none rounded-full border border-dashed border-control"
        style={{ width: size, height: size }}
      >
        <span className="sr-only">Unassigned</span>
      </span>
    ) : null;
  }
  return (
    <span
      title={`Assigned to ${person.name}`}
      className="grid flex-none place-items-center rounded-full bg-[#f4ecdf] text-ink shadow-[0_0_0_2px_#fff]"
      style={{ width: size, height: size, fontSize: size < 24 ? 9.5 : 11, fontWeight: 600 }}
    >
      <span aria-hidden>{person.initials}</span>
      <span className="sr-only">Assigned to {person.name}</span>
    </span>
  );
}
