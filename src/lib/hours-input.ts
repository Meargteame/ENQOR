import { UserError } from "@/lib/errors";
import type { Day, Window } from "@/lib/settings";

/** In the order people read a week. */
export const HOUR_DAYS: Day[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** "08:00-12:00, 13:00-17:00" as typed or posted by the hours editors. Empty means closed. */
export function parseWindows(input: string | null): Window[] {
  if (!input) return [];
  return input
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^(\d{1,2}):?(\d{2})\s*-\s*(\d{1,2}):?(\d{2})$/);
      if (!m) throw new UserError(`Couldn't read hours "${s}". Use 08:00-17:00.`);
      const [h1, m1, h2, m2] = [m[1], m[2], m[3], m[4]].map(Number);
      if (h1 > 23 || h2 > 24 || m1 > 59 || m2 > 59 || (h2 === 24 && m2 > 0)) {
        throw new UserError(`"${s}" isn't a real time. Use 24-hour times like 08:00-17:00.`);
      }
      // "8:00-5:00" meant 8 AM to 5 PM, but saved as-is it means never open (FIX-LIST B-10).
      if (h2 * 60 + m2 <= h1 * 60 + m1) {
        throw new UserError(`"${s}" closes before it opens. Use 24-hour times: 5 PM is 17:00, so 08:00-17:00.`);
      }
      const pad = (h: string) => h.padStart(2, "0");
      return [`${pad(m[1])}:${m[2]}`, `${pad(m[3])}:${m[4]}`] as Window;
    });
}
