import { describe, expect, it } from "vitest";
import {
  addBusinessMinutes,
  describeTime,
  detectEmergency,
  firstName,
  guessServiceType,
  isBusinessOpen,
  isQuietTime,
  nextAllowedSendTime,
  nextOpenTime,
  normalizeEmail,
  normalizePhone,
  parseOptOut,
  renderTemplate,
} from "@/lib/workflows/rules";
import { DEFAULT_SETTINGS, resolveSettings } from "@/lib/settings";

const TZ = "America/Chicago";
const hours = DEFAULT_SETTINGS.businessHours;
// 2026-12-02 is a Wednesday. Chicago is UTC-6 in December.
const at = (iso: string) => new Date(iso);

describe("business hours", () => {
  it("is open Wednesday 10:00 local", () => {
    expect(isBusinessOpen(at("2026-12-02T16:00:00Z"), TZ, hours)).toBe(true);
  });
  it("is closed Wednesday 18:30 local and Sunday", () => {
    expect(isBusinessOpen(at("2026-12-03T00:30:00Z"), TZ, hours)).toBe(false);
    expect(isBusinessOpen(at("2026-12-06T16:00:00Z"), TZ, hours)).toBe(false);
  });
  it("finds next open time from Saturday evening -> Monday 08:00", () => {
    const next = nextOpenTime(at("2026-12-06T01:00:00Z"), TZ, hours); // Sat 19:00
    expect(next?.toISOString()).toBe("2026-12-07T14:00:00.000Z"); // Mon 08:00 CST
  });
  it("SLA clock pauses overnight", () => {
    // Wed 16:50 local + 15 business minutes = Thu 08:05 local
    const due = addBusinessMinutes(at("2026-12-02T22:50:00Z"), TZ, hours, 15);
    expect(due.toISOString()).toBe("2026-12-03T14:05:00.000Z");
  });
  it("SLA during open hours is plain minutes", () => {
    const due = addBusinessMinutes(at("2026-12-02T16:00:00Z"), TZ, hours, 15);
    expect(due.toISOString()).toBe("2026-12-02T16:15:00.000Z");
  });
});

describe("quiet hours", () => {
  const s = DEFAULT_SETTINGS;
  it("21:00 local is quiet, 12:00 is not", () => {
    expect(isQuietTime(at("2026-12-03T03:00:00Z"), TZ, s.quietHours)).toBe(true);
    expect(isQuietTime(at("2026-12-02T18:00:00Z"), TZ, s.quietHours)).toBe(false);
  });
  it("holds a follow-up from 21:00 until 08:00 next day", () => {
    const t = nextAllowedSendTime(at("2026-12-03T03:00:00Z"), TZ, s, { followup: true });
    expect(t.toISOString()).toBe("2026-12-03T14:00:00.000Z");
  });
  it("skips Sunday for follow-ups but not for replies", () => {
    const satNight = at("2026-12-06T03:00:00Z"); // Sat 21:00 local
    expect(nextAllowedSendTime(satNight, TZ, s, { followup: true }).toISOString()).toBe("2026-12-07T14:00:00.000Z");
    expect(nextAllowedSendTime(satNight, TZ, s, { followup: false }).toISOString()).toBe("2026-12-06T14:00:00.000Z");
  });
  it("sends immediately when allowed", () => {
    const noon = at("2026-12-02T18:00:00Z");
    expect(nextAllowedSendTime(noon, TZ, s, { followup: true })).toBe(noon);
  });
});

describe("opt-out parsing", () => {
  it.each(["STOP", "stop", " Stop. ", "UNSUBSCRIBE", "cancel", "quit", "END", "stop all", "Revoke"])("%s -> stop", (b) => {
    expect(parseOptOut(b)).toBe("stop");
  });
  it.each(["please stop texting me", "Don't text me again", "remove me from your list", "dont message me"])(
    "plain language '%s' -> stop",
    (b) => expect(parseOptOut(b)).toBe("stop"),
  );
  it.each(["START", "unstop"])("%s -> start", (b) => expect(parseOptOut(b)).toBe("start"));
  it.each(["Yes please book me in", "my AC won't stop making noise", "Can you come at the end of the week?"])(
    "normal reply '%s' -> null",
    (b) => expect(parseOptOut(b)).toBeNull(),
  );
});

describe("classification", () => {
  it("detects emergencies", () => {
    expect(detectEmergency("We smell gas near the furnace", DEFAULT_SETTINGS.emergencyKeywords)).toBe(true);
    expect(detectEmergency("No heat since last night", DEFAULT_SETTINGS.emergencyKeywords)).toBe(true);
    expect(detectEmergency("Annual tune-up please", DEFAULT_SETTINGS.emergencyKeywords)).toBe(false);
  });
  it("guesses service type", () => {
    expect(guessServiceType("Furnace won't turn on, no heat")).toBe("no_heat");
    expect(guessServiceType("AC is blowing warm air")).toBe("no_cool");
    expect(guessServiceType("Looking for a quote on a new system")).toBe("replacement");
    expect(guessServiceType("Need a tune-up before winter")).toBe("maintenance");
    expect(guessServiceType("Thermostat is broken")).toBe("repair");
    expect(guessServiceType("hello")).toBe("other");
  });
});

describe("contact helpers", () => {
  it("normalizes phones", () => {
    expect(normalizePhone("(512) 555-0142")).toBe("+15125550142");
    expect(normalizePhone("1-512-555-0142")).toBe("+15125550142");
    expect(normalizePhone("+44 20 7946 0958")).toBe("+442079460958");
    expect(normalizePhone("555-0142")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });
  it("normalizes emails", () => {
    expect(normalizeEmail(" Jane@Example.COM ")).toBe("jane@example.com");
    expect(normalizeEmail("not-an-email")).toBeNull();
  });
  it("first names", () => {
    expect(firstName("jane doe")).toBe("Jane");
    expect(firstName(null)).toBe("there");
  });
  it("renders templates and drops missing vars", () => {
    expect(renderTemplate("Hi {{first_name}}, {{company}} {{missing}} here.", { first_name: "Jane", company: "Acme HVAC" })).toBe(
      "Hi Jane, Acme HVAC here.",
    );
  });
  it("describes times relative to now", () => {
    const now = at("2026-12-02T23:00:00Z"); // Wed 17:00 local
    expect(describeTime(at("2026-12-03T14:00:00Z"), now, TZ)).toBe("tomorrow at 8:00 AM");
    expect(describeTime(at("2026-12-07T14:00:00Z"), now, TZ)).toBe("Monday at 8:00 AM");
  });
});

describe("settings", () => {
  it("merges stored overrides over defaults", () => {
    const s = resolveSettings({ slaMinutes: 5, templates: { ack_sms_open: "Custom" } as Record<string, string> });
    expect(s.slaMinutes).toBe(5);
    expect(s.templates.ack_sms_open).toBe("Custom");
    expect(s.templates.missed_call_sms).toBe(DEFAULT_SETTINGS.templates.missed_call_sms);
    expect(s.sequences.quoteSent.enabled).toBe(true);
    expect(s.quotes).toEqual({ validDays: 30, nudgeDays: 3 });
  });
});

describe("zoned task times", () => {
  it("reads a wall time in the business's time zone", async () => {
    const { zonedInputToDate, dateToZonedInput } = await import("@/lib/workflows/rules");
    expect(zonedInputToDate("2026-12-10T14:00", "America/Chicago")!.toISOString()).toBe("2026-12-10T20:00:00.000Z");
    expect(zonedInputToDate("2026-07-10T14:00", "America/Chicago")!.toISOString()).toBe("2026-07-10T19:00:00.000Z"); // daylight time
    expect(dateToZonedInput(new Date("2026-12-10T20:00:00Z"), "America/Chicago")).toBe("2026-12-10T14:00");
    expect(zonedInputToDate("not a date", "America/Chicago")).toBeNull();
  });
});

describe("visit windows", () => {
  it("formats an arrival window in the business time zone", async () => {
    const { fmtVisitWindow } = await import("@/lib/workflows/rules");
    expect(fmtVisitWindow("2026-12-04T14:00:00Z", "2026-12-04T16:00:00Z", "America/Chicago")).toBe("Fri, Dec 4, 8\u201310 AM");
    expect(fmtVisitWindow("2026-12-04T17:00:00Z", "2026-12-04T19:00:00Z", "America/Chicago")).toBe("Fri, Dec 4, 11 AM\u20131 PM");
    expect(fmtVisitWindow("2026-12-04T20:30:00Z", "2026-12-04T22:00:00Z", "America/Chicago")).toBe("Fri, Dec 4, 2:30\u20134 PM");
  });
});

describe("replies and urgent words", () => {
  it("finds the urgent word, cleans lists, parses senders and strips quoted replies", async () => {
    const r = await import("@/lib/workflows/rules");
    expect(r.matchEmergency("We have NO HEAT since last night", ["gas smell", "no heat"])).toBe("no heat");
    expect(r.matchEmergency("Tuesday works", ["no heat"])).toBeNull();
    expect(r.cleanKeywords([" Water Leak ", "water leak", "", "no  heat"])).toEqual(["water leak", "no heat"]);
    expect(r.parseEmailAddress('"Dana W" <Dana@Example.com>')).toEqual({ email: "dana@example.com", name: "Dana W" });
    expect(r.parseEmailAddress("dana@example.com")).toEqual({ email: "dana@example.com", name: null });
    expect(r.stripQuotedReply("Yes please.\n\nOn Mon, Dec 1, 2026 at 9:00 AM Rivera wrote:\n> hi")).toBe("Yes please.");
    expect(r.stripQuotedReply("Sounds good\r\n-----Original Message-----\r\nFrom: x")).toBe("Sounds good");
    expect(r.stripQuotedReply("Line one\nLine two\n--\nDana")).toBe("Line one\nLine two");
  });
});

describe("on-call shifts", () => {
  it("run midday to midday", async () => {
    const r = await import("@/lib/workflows/rules");
    const tz = "America/Chicago";
    expect(r.onCallDay(new Date("2026-12-03T03:00:00Z"), tz)).toBe("wed"); // Wed 9 PM
    expect(r.onCallDay(new Date("2026-12-03T09:00:00Z"), tz)).toBe("wed"); // Thu 3 AM
    expect(r.onCallDay(new Date("2026-12-03T19:00:00Z"), tz)).toBe("thu"); // Thu 1 PM
    const days = { sun: null, mon: null, tue: null, wed: "u1", thu: null, fri: null, sat: null };
    expect(r.scheduledOnCall(new Date("2026-12-03T09:00:00Z"), tz, { useSchedule: true, days })).toBe("u1");
    expect(r.scheduledOnCall(new Date("2026-12-03T19:00:00Z"), tz, { useSchedule: true, days })).toBeNull();
    expect(r.scheduledOnCall(new Date("2026-12-03T19:00:00Z"), tz, { useSchedule: false, days })).toBeUndefined();
  });
});

describe("quotes", () => {
  it("prices and nudges", async () => {
    const r = await import("@/lib/workflows/rules");
    expect(r.quoteLow([{ amount: 8900 }, { amount: null }, { amount: 6400 }])).toBe(6400);
    expect(r.quoteHigh([{ amount: 8900 }, { amount: 6400 }])).toBe(8900);
    expect(r.quoteLow([{ amount: null }])).toBeNull();
    const now = new Date("2026-12-10T12:00:00Z");
    const q = { status: "sent", sent_at: "2026-12-06T12:00:00Z", responded_at: null };
    expect(r.quoteNeedsNudge(q, null, now, 3)).toBe(true);
    expect(r.quoteNeedsNudge(q, "2026-12-09T12:00:00Z", now, 3)).toBe(false); // someone called yesterday
    expect(r.quoteNeedsNudge({ ...q, responded_at: "2026-12-07T00:00:00Z" }, null, now, 3)).toBe(false);
    expect(r.quoteNeedsNudge({ ...q, status: "accepted" }, null, now, 3)).toBe(false);
  });
});
