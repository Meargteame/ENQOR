import { TASK_LABEL, type TaskKind } from "@/lib/types";
import { dateToZonedInput } from "@/lib/workflows/rules";

/** Line icon per follow-up kind. */
export function TaskKindIcon({ kind, className = "" }: { kind: TaskKind; className?: string }) {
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
    className: `flex-none ${className}`,
  };
  switch (kind) {
    case "call_back":
      return (
        <svg {...common}>
          <path d="M3 2.5h2.5l1.2 3-1.5 1a8 8 0 0 0 4.3 4.3l1-1.5 3 1.2V13a1 1 0 0 1-1 1A11.5 11.5 0 0 1 2 3.5a1 1 0 0 1 1-1Z" />
        </svg>
      );
    case "send_quote":
      return (
        <svg {...common}>
          <path d="M4 1.5h5.5L12.5 4.5V14a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5Z" />
          <path d="M9 1.5v3.5h3.5M6 8.5h4M6 11h2.5" />
        </svg>
      );
    case "check_in":
      return (
        <svg {...common}>
          <path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v6a1.5 1.5 0 0 1-1.5 1.5H7l-3 2.5v-2.5A1.5 1.5 0 0 1 2.5 10Z" />
        </svg>
      );
    case "visit":
      return (
        <svg {...common}>
          <path d="M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14Z" />
          <circle cx="8" cy="6.5" r="1.6" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <rect x="2.5" y="3" width="11" height="10.5" rx="2" />
          <path d="M2.5 6.5h11M5.5 1.5v3M10.5 1.5v3" />
        </svg>
      );
  }
}

export const TASK_TONE: Record<TaskKind, string> = {
  call_back: "bg-[#fbe5d8] text-[#b4561b]",
  send_quote: "bg-[#ebe3fb] text-[#5b3fa8]",
  check_in: "bg-[#dbe6fb] text-[#1246cc]",
  visit: "bg-[#e4f4ea] text-[#0b6b34]",
  other: "bg-[#efebe3] text-[#4a4545]",
};

export function TaskKindTile({ kind, size = 30 }: { kind: TaskKind; size?: number }) {
  return (
    <span aria-hidden className={`grid flex-none place-items-center rounded-[9px] ${TASK_TONE[kind]}`} style={{ width: size, height: size }}>
      <TaskKindIcon kind={kind} />
    </span>
  );
}

export const taskTitle = (kind: TaskKind, note: string | null) => (note ? `${TASK_LABEL[kind]}: ${note}` : TASK_LABEL[kind]);

const dayKey = (d: Date, tz: string) => dateToZonedInput(d, tz).slice(0, 10);

/** "Today 2:00 PM", "Tomorrow 9:00 AM", "Thu 9:00 AM" (this week) or "Dec 18, 9:00 AM". */
export function fmtDue(iso: string, now: Date, tz: string) {
  const d = new Date(iso);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d);
  const today = dayKey(now, tz);
  const tomorrow = dayKey(new Date(now.getTime() + 86_400_000), tz);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000), tz);
  const k = dayKey(d, tz);
  if (k === today) return `Today ${time}`;
  if (k === tomorrow) return `Tomorrow ${time}`;
  if (k === yesterday) return `Yesterday ${time}`;
  const days = (d.getTime() - now.getTime()) / 86_400_000;
  if (days > 0 && days < 6) return `${new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(d)} ${time}`;
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
}

export type DueState = "overdue" | "today" | "later";
export function dueState(iso: string, now: Date, tz: string): DueState {
  const d = new Date(iso);
  if (d.getTime() < now.getTime()) return "overdue";
  return dayKey(d, tz) === dayKey(now, tz) ? "today" : "later";
}

/** Quick picks for the due time, as datetime-local values in the business's time zone. */
export function duePresets(now: Date, tz: string) {
  const local = dateToZonedInput(now, tz); // "YYYY-MM-DDTHH:mm"
  const [y, m, d] = local.slice(0, 10).split("-").map(Number) as [number, number, number];
  const atNine = (addDays: number) => {
    const t = new Date(Date.UTC(y, m - 1, d + addDays));
    return `${t.toISOString().slice(0, 10)}T09:00`;
  };
  const inHours = (h: number) => {
    const t = new Date(now.getTime() + h * 3_600_000);
    const v = dateToZonedInput(t, tz);
    // round up to the next quarter hour
    const mins = Number(v.slice(14, 16));
    const up = Math.ceil(mins / 15) * 15;
    return up === 60 ? dateToZonedInput(new Date(t.getTime() + (60 - mins) * 60_000), tz) : `${v.slice(0, 14)}${String(up).padStart(2, "0")}`;
  };
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sun
  const toMonday = ((8 - weekday) % 7) || 7;
  return [
    { label: "In 1 hour", value: inHours(1) },
    { label: "In 3 hours", value: inHours(3) },
    { label: "Tomorrow 9 AM", value: atNine(1) },
    { label: "In 2 days", value: atNine(2) },
    { label: "Next Monday", value: atNine(toMonday) },
  ];
}
