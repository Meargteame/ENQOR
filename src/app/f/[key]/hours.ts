import type { OrgSettings } from "@/lib/settings";
import { describeTime, isBusinessOpen, localParts, nextOpenTime, toMinutes } from "@/lib/workflows/rules";

export type OpenStatus = { open: boolean; label: string; when: string | null };

const fmtClock = (hhmm: string) => {
  const m = toMinutes(hhmm);
  const h = Math.floor(m / 60) % 24;
  const min = m % 60;
  return `${h % 12 || 12}:${String(min).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/**
 * Open / closed line for the public form, from the business's own hours.
 * Open → "Open now · until 5:00 PM". Closed → "Closed · opens tomorrow at 8:00 AM" (when = "tomorrow at 8:00 AM").
 * No hours set at all → null (we say nothing rather than guess).
 */
export function openStatus(now: Date, tz: string, hours: OrgSettings["businessHours"]): OpenStatus | null {
  if (!Object.values(hours).some((w) => w?.length)) return null;
  if (isBusinessOpen(now, tz, hours)) {
    const { day, minutes } = localParts(now, tz);
    const win = (hours[day] ?? []).find(([a, b]) => minutes >= toMinutes(a) && minutes < toMinutes(b));
    return { open: true, label: win ? `Open now · until ${fmtClock(win[1])}` : "Open now", when: null };
  }
  const next = nextOpenTime(now, tz, hours);
  if (!next) return null;
  const when = describeTime(next, now, tz).replace(/ (AM|PM)$/, "\u00a0$1"); // keep "8:00 AM" on one line
  return { open: false, label: `Closed · opens ${when}`, when };
}
