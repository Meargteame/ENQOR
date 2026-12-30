/**
 * Pure rules for booking a visit by text (no database, no network): which arrival windows are open,
 * what a customer's reply means, and how the texts read. Everything here works from fixed words, so it
 * costs nothing beyond the texts and never makes up an answer.
 */
import type { BookingSettings, Day, Window } from "@/lib/settings";
import { DAYS, dateToZonedInput, fmtVisitWindow, zonedInputToDate } from "./rules";

export interface Slot {
  startsAt: string;
  endsAt: string;
}

type Taken = { starts_at: string; ends_at: string };

const HOUR = 3_600_000;
/** How long an offered list of times can still be answered with a number. */
export const OFFER_HOURS = 24;
export const OFFER_SIZE = 3;
/** One text never lists more than this many times on the same day, so there's always another day to pick. */
const PER_DAY = 2;

/** "2026-12-31" plus n days, as a calendar date (no clock, so daylight saving can't shift it). */
function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 24 * HOUR).toISOString().slice(0, 10);
}

/** Every arrival window that still has room, soonest first. */
export function openSlots(now: Date, tz: string, booking: BookingSettings, taken: Taken[]): Slot[] {
  const today = dateToZonedInput(now, tz).slice(0, 10);
  const earliest = now.getTime() + booking.noticeHours * HOUR;
  const busy = taken.map((t) => [Date.parse(t.starts_at), Date.parse(t.ends_at)] as const);
  const windows = [...booking.windows].sort((a, b) => a[0].localeCompare(b[0]));
  const out: Slot[] = [];
  for (let i = 0; i <= booking.daysAhead; i++) {
    const date = addDays(today, i);
    const day = DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] as Day;
    if (!booking.days.includes(day) || booking.daysOff.includes(date)) continue;
    for (const [from, to] of windows) {
      const start = zonedInputToDate(`${date}T${from}`, tz);
      const end = zonedInputToDate(`${date}T${to}`, tz);
      if (!start || !end || start.getTime() < earliest) continue;
      const booked = busy.filter(([a, b]) => a < end.getTime() && b > start.getTime()).length;
      if (booked < booking.perWindow) out.push({ startsAt: start.toISOString(), endsAt: end.toISOString() });
    }
  }
  return out;
}

/** Open times by day, for the booking page. `date` is the business's own calendar day. */
export type SlotDay = { date: string; weekday: string; short: string; long: string; slots: Array<Slot & { label: string }> };
export function slotDays(open: Slot[], tz: string): SlotDay[] {
  const out: SlotDay[] = [];
  for (const s of open) {
    const at = new Date(s.startsAt);
    const date = dateToZonedInput(at, tz).slice(0, 10);
    const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: tz, ...o }).format(at);
    if (out.at(-1)?.date !== date) out.push({ date, weekday: part({ weekday: "short" }), short: part({ month: "short", day: "numeric" }), long: part({ weekday: "long", month: "long", day: "numeric" }), slots: [] });
    out.at(-1)!.slots.push({ ...s, label: fmtVisitWindow(s.startsAt, s.endsAt, tz).split(", ").pop()! });
  }
  return out;
}

/** The next few times to put in one text: the soonest ones not shown yet, at most two on any day. */
export function pickOffer(open: Slot[], shown: string[], tz: string): Slot[] {
  const perDay = new Map<string, number>();
  const out: Slot[] = [];
  for (const s of open) {
    if (shown.includes(s.startsAt)) continue;
    const date = dateToZonedInput(new Date(s.startsAt), tz).slice(0, 10);
    const n = perDay.get(date) ?? 0;
    if (n >= PER_DAY) continue;
    perDay.set(date, n + 1);
    out.push(s);
    if (out.length === OFFER_SIZE) break;
  }
  return out;
}

const tidy = (body: string) => body.toLowerCase().replace(/[‘’`]/g, "'").replace(/[.!,)(]+/g, " ").replace(/\s+/g, " ").trim();

const WORD_NUMBER: Record<string, number> = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3 };
const POLITE = "(?: (?:please|pls|plz|works|works for me|is good|is fine|is great|good|great|ok|okay|thanks|thank you|sounds good|would be great))*";
const PICK = new RegExp(`^(?:(?:ok|okay|yes|hi|let's do|lets do|i'll take|ill take|the|option|number|no|time|slot|#) ?)*(\\d|one|two|three|first|second|third)(?: (?:one|option|slot|time))?${POLITE}$`);

/**
 * Which of the offered times a reply picks (1 = the first), or null. Strict on purpose: "2", "option 2
 * please" and "the second one works" count; "2 units need service" goes to a person.
 */
export function parsePick(body: string, offered: number): number | null {
  const m = tidy(body).match(PICK);
  if (!m) return null;
  const n = WORD_NUMBER[m[1]!] ?? Number(m[1]);
  return n >= 1 && n <= offered ? n : null;
}

export const wantsMore = (body: string) => /^(?:more|other|others|none|other times?|more times?|more options?|none of (?:these|those|them)(?: work)?|different times?)(?: please| pls| thanks)?$/.test(tidy(body));

export const wantsChange = (body: string) => /^(?:please |can i |i need to |need to )?(?:change|reschedule|move)(?: it| time| my (?:visit|appointment|time)| the (?:visit|appointment|time))?(?: please| pls)?$/.test(tidy(body));

/** "BOOK", "schedule a visit", "can I make an appointment": they want a time, whatever the job is. */
export function wantsToBook(body: string): boolean {
  const t = tidy(body);
  if (/\b(?:cancel|already|not|don't|dont|didn't|missed)\b/.test(t)) return false;
  if (/^(?:book|booking|schedule|appointment|appt|book it|book now|book me|book please)(?: please| pls)?$/.test(t)) return true;
  return /\b(?:book|schedule|make|set up|setup|get|need|want|like)\b.{0,30}\b(?:appointment|appt|visit|service call|a time)\b/.test(t) || /\b(?:book|schedule)\b.{0,20}\b(?:service|repair|tune[- ]?up|maintenance|estimate|someone|a tech(?:nician)?)\b/.test(t);
}

/** Gas or carbon monoxide: never a booking. The person needs the safety line and a call. */
export const isDanger = (body: string | null | undefined) =>
  /\bgas (?:smell|odou?r|leak)|\bsmell(?:s|ing)?(?: like| of)? gas\b|\bleaking gas\b|\bcarbon monoxide\b|\bco (?:alarm|detector)\b|\brotten eggs?\b/i.test(body ?? "");

/**
 * Name and address from one reply ("Dana Whitfield, 12 Oak St, Austin 78701"). The address is kept in
 * the customer's own words. Null when it doesn't look like an address, so a question goes to a person.
 */
export function parseDetails(body: string): { name: string | null; address: string } | null {
  const text = body.replace(/\s+/g, " ").trim();
  if (text.length > 200 || text.includes("?")) return null;
  const at = text.search(/\d{1,6}[a-z]?\s+(?:[nsew]{1,2}\.?\s+)?(?:\d+(?:st|nd|rd|th)\b|[a-z]{2,})/i);
  if (at < 0) return null;
  const address = text.slice(at).trim();
  // "2 units", "3 pm", "10 years old": a number and a word, but not a street.
  if (/^\d+\s*(?:am|pm|units?|years?|yrs?|days?|weeks?|hours?|hrs?|minutes?|mins?|times?|tons?|of|or|and|is|works?|o'?clock)\b/i.test(address)) return null;
  const name = text
    .slice(0, at)
    .replace(/^(?:hi|hello|hey|yes|ok|okay|sure|it'?s|this is|my name is|name is|i'?m)[\s,]+/i, "")
    .replace(/[\s,.;:-]+(?:at|address is|my address is|address)?[\s,.;:-]*$/i, "")
    .trim();
  return { name: /^[a-z][a-z.' -]{1,40}$/i.test(name) && name.split(" ").length <= 4 ? name : null, address };
}

/** A time range in plain characters: an en dash would make the phone company bill the text as two or three. */
export const smsWindow = (s: Slot, tz: string) => fmtVisitWindow(s.startsAt, s.endsAt, tz).replace(/\u2013/g, "-");

const nice = (note: string | null) => (note ? ` ${/[.!?]$/.test(note) ? note : `${note}.`}` : "");

/** What picking a time agrees to. Stored word for word with the visit. */
export const visitConsentText = (reviews: boolean) => `We'll text you about the visit${reviews ? " and how it went" : ""}. Reply STOP to opt out.`;

/** `again`: they already had the price and the "we'll text you" line in this conversation, so it isn't repeated (and paid for) twice. */
export function offerText(o: { company: string; slots: Slot[]; tz: string; feeNote: string | null; lead: string; reviews: boolean; again?: boolean }): string {
  const list = o.slots.map((s, i) => `${i + 1}) ${smsWindow(s, o.tz)}`).join("\n");
  const nums = o.slots.map((_, i) => i + 1);
  const pick = nums.length === 1 ? "1" : `${nums.slice(0, -1).join(", ")} or ${nums.at(-1)}`;
  return `${o.company}: ${o.lead}\n${list}\nReply ${pick} to book, or MORE for other times.${o.again ? "" : `${nice(o.feeNote)} ${visitConsentText(o.reviews)}`}`;
}

/** Adds "Reply BOOK to pick a visit time." to a text, before its STOP line, unless it already mentions BOOK. */
export function withBookingHint(body: string): string {
  if (/\bBOOK\b/.test(body)) return body;
  const hint = "Reply BOOK to pick a visit time.";
  const at = body.search(/(?:Text|Reply) STOP\b/i);
  return at < 0 ? `${body} ${hint}` : `${body.slice(0, at)}${hint} ${body.slice(at)}`;
}

/** "08:00-10:00" windows that make sense: real times, ending after they start. */
export function validWindow(w: unknown): w is Window {
  const t = /^([01]\d|2[0-3]):[0-5]\d$/;
  return Array.isArray(w) && w.length === 2 && t.test(String(w[0])) && t.test(String(w[1])) && String(w[0]) < String(w[1]);
}
