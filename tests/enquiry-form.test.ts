/**
 * Session B — D.8 public enquiry form: the open / closed line from the business's own hours.
 */
import { describe, expect, it } from "vitest";
import { openStatus } from "@/app/f/[key]/hours";
import { DEFAULT_SETTINGS } from "@/lib/settings";

const TZ = "America/Chicago";
const hours = DEFAULT_SETTINGS.businessHours; // Mon–Fri 8–5, Sat 9–1, Sun closed
// 2026-12-07 is a Monday. Chicago is UTC-6 in December.
const at = (iso: string) => new Date(iso);

describe("D.8 open status", () => {
  it("open during hours, with today's closing time", () => {
    expect(openStatus(at("2026-12-07T16:00:00Z"), TZ, hours)).toEqual({ open: true, label: "Open now · until 5:00 PM", when: null });
  });

  it("closed in the evening, opening tomorrow", () => {
    expect(openStatus(at("2026-12-08T01:30:00Z"), TZ, hours)).toEqual({ open: false, label: "Closed · opens tomorrow at 8:00 AM", when: "tomorrow at 8:00 AM" });
  });

  it("closed early the same day, opening later today", () => {
    expect(openStatus(at("2026-12-07T12:00:00Z"), TZ, hours)?.label).toBe("Closed · opens today at 8:00 AM");
  });

  it("Saturday afternoon skips closed Sunday to Monday", () => {
    expect(openStatus(at("2026-12-12T21:00:00Z"), TZ, hours)?.label).toBe("Closed · opens Monday at 8:00 AM");
  });

  it("Saturday morning closes at 1:00 PM", () => {
    expect(openStatus(at("2026-12-12T16:00:00Z"), TZ, hours)?.label).toBe("Open now · until 1:00 PM");
  });

  it("says nothing when no hours are set", () => {
    const none = { sun: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] };
    expect(openStatus(at("2026-12-07T16:00:00Z"), TZ, none)).toBeNull();
  });
});
