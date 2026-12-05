import type { ApptKind } from "@/lib/types";
import { dateToZonedInput, fmtVisitWindow } from "@/lib/workflows/rules";

/** Line icon per visit kind. */
export function ApptKindIcon({ kind }: { kind: ApptKind }) {
  const common = {
    width: 15,
    height: 15,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: "flex-none",
  };
  switch (kind) {
    case "estimate": // clipboard
      return (
        <svg {...common}>
          <rect x="3" y="2.5" width="10" height="12" rx="1.5" />
          <path d="M6 2.5V1.8h4v.7M5.5 7h5M5.5 9.5h5M5.5 12h3" />
        </svg>
      );
    case "install": // outdoor unit
      return (
        <svg {...common}>
          <rect x="1.8" y="3.5" width="12.4" height="9" rx="1.5" />
          <circle cx="6" cy="8" r="2.6" />
          <path d="M10.5 6h2M10.5 8h2M10.5 10h2M4 12.5v1.5M12 12.5v1.5" />
        </svg>
      );
    case "maintenance": // shield tick
      return (
        <svg {...common}>
          <path d="M8 1.8 13 3.6v4c0 3.2-2.2 5.6-5 6.6-2.8-1-5-3.4-5-6.6v-4Z" />
          <path d="m5.6 8 1.7 1.7 3.2-3.4" />
        </svg>
      );
    default: // wrench
      return (
        <svg {...common}>
          <path d="M10.2 2.2a3.5 3.5 0 0 0-3.9 4.8L2.4 10.9a1.4 1.4 0 0 0 2 2L8.3 9a3.5 3.5 0 0 0 4.8-3.9l-2 2-1.9-.4-.4-1.9Z" />
        </svg>
      );
  }
}

export const APPT_TONE: Record<ApptKind, string> = {
  estimate: "bg-[#ebe3fb] text-[#5b3fa8]",
  service: "bg-[#fbe5d8] text-[#b4561b]",
  install: "bg-[#dbe6fb] text-[#1246cc]",
  maintenance: "bg-[#e4f4ea] text-[#0b6b34]",
};

export function ApptKindTile({ kind, size = 30 }: { kind: ApptKind; size?: number }) {
  return (
    <span aria-hidden className={`grid flex-none place-items-center rounded-[9px] ${APPT_TONE[kind]}`} style={{ width: size, height: size }}>
      <ApptKindIcon kind={kind} />
    </span>
  );
}

/** Standard HVAC arrival windows (local time). */
export const WINDOWS = [
  { label: "8–10 AM", start: "08:00", end: "10:00" },
  { label: "10–12", start: "10:00", end: "12:00" },
  { label: "12–2 PM", start: "12:00", end: "14:00" },
  { label: "2–4 PM", start: "14:00", end: "16:00" },
  { label: "4–6 PM", start: "16:00", end: "18:00" },
];

export const dayKey = (d: Date | string, tz: string) => dateToZonedInput(new Date(d), tz).slice(0, 10);

/** Quick day picks: Today, Tomorrow and the next few working days (Sundays skipped). */
export function dayPresets(now: Date, tz: string) {
  const out: Array<{ label: string; value: string }> = [];
  for (let i = 0; out.length < 5 && i < 9; i++) {
    const d = new Date(now.getTime() + i * 86_400_000);
    const wd = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(d);
    if (wd === "Sun" && i > 0) continue;
    out.push({ label: i === 0 ? "Today" : i === 1 ? "Tomorrow" : wd, value: dayKey(d, tz) });
  }
  return out;
}

/** "8–10 AM" (the window without the day). */
export const windowLabel = (startsAt: string, endsAt: string, tz: string) => fmtVisitWindow(startsAt, endsAt, tz).split(", ").slice(2).join(", ");

/** "Today", "Tomorrow" or "Fri, Dec 4". */
export function dayLabel(iso: string, now: Date, tz: string) {
  const k = dayKey(iso, tz);
  if (k === dayKey(now, tz)) return "Today";
  if (k === dayKey(new Date(now.getTime() + 86_400_000), tz)) return "Tomorrow";
  if (k === dayKey(new Date(now.getTime() - 86_400_000), tz)) return "Yesterday";
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
}

/** A small tear-off calendar leaf: month on a coloured strip, the day number below. */
export function DateLeaf({ iso, tz, muted = false }: { iso: string; tz: string; muted?: boolean }) {
  const d = new Date(iso);
  const month = new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short" }).format(d);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: tz, day: "numeric" }).format(d);
  return (
    <span aria-hidden className="flex w-10 flex-none flex-col overflow-hidden rounded-[9px] bg-white shadow-[0_0_0_1px_var(--color-line)]">
      <span className={`py-[1px] text-center text-[10px] uppercase tracking-[0.06em] text-white ${muted ? "bg-[#a9a39a]" : "bg-[#0f6e66]"}`} style={{ fontWeight: 600 }}>
        {month}
      </span>
      <span className="num py-0.5 text-center text-[16px] leading-[22px] text-ink" style={{ fontWeight: 600 }}>
        {day}
      </span>
    </span>
  );
}
