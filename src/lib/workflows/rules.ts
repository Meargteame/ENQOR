/**
 * Pure business rules (no database, no network) so they can be unit tested.
 */
import type { Day, OrgSettings, Window } from "@/lib/settings";
import type { ServiceType } from "@/lib/types";

const DAYS: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const fmtCache = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

/** Day of week and minutes-since-midnight in the given time zone. */
export function localParts(date: Date, tz: string): { day: Day; minutes: number } {
  const parts = formatter(tz).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const day = get("weekday").slice(0, 3).toLowerCase() as Day;
  return { day, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

function inWindows(minutes: number, windows: Window[]): boolean {
  return windows.some(([a, b]) => minutes >= toMinutes(a) && minutes < toMinutes(b));
}

export function isBusinessOpen(date: Date, tz: string, hours: OrgSettings["businessHours"]): boolean {
  const { day, minutes } = localParts(date, tz);
  return inWindows(minutes, hours[day] ?? []);
}

export function isQuietTime(date: Date, tz: string, quiet: OrgSettings["quietHours"]): boolean {
  const { minutes } = localParts(date, tz);
  const start = toMinutes(quiet.start);
  const end = toMinutes(quiet.end);
  if (start === end) return false;
  // Window may wrap midnight (20:00 -> 08:00).
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

const MINUTE = 60_000;
const SEARCH_LIMIT_MIN = 8 * 24 * 60;

/**
 * Earliest time at or after `from` when an automated customer message may be sent.
 * Follow-ups additionally skip Sundays when configured. (The runner lets an instant
 * reply to a customer who contacted us minutes ago go out immediately.)
 */
export function nextAllowedSendTime(
  from: Date,
  tz: string,
  settings: Pick<OrgSettings, "quietHours" | "noSundayFollowups">,
  opts: { followup: boolean },
): Date {
  const allowed = (d: Date) =>
    !isQuietTime(d, tz, settings.quietHours) &&
    !(opts.followup && settings.noSundayFollowups && localParts(d, tz).day === "sun");
  if (allowed(from)) return from;
  // Step in 5-minute increments, aligned so the result lands on a clean minute.
  let t = new Date(Math.ceil(from.getTime() / (5 * MINUTE)) * 5 * MINUTE);
  for (let i = 0; i < SEARCH_LIMIT_MIN / 5; i++) {
    if (allowed(t)) return t;
    t = new Date(t.getTime() + 5 * MINUTE);
  }
  return from; // misconfigured (always quiet): don't block forever
}

/** Next moment the business is open, or null if it never opens in the next 8 days. */
export function nextOpenTime(from: Date, tz: string, hours: OrgSettings["businessHours"]): Date | null {
  let t = new Date(Math.ceil(from.getTime() / MINUTE) * MINUTE);
  for (let i = 0; i < SEARCH_LIMIT_MIN; i++) {
    if (isBusinessOpen(t, tz, hours)) return t;
    t = new Date(t.getTime() + MINUTE);
  }
  return null;
}

/** Adds N minutes of business-open time (SLA clocks pause while closed). */
export function addBusinessMinutes(from: Date, tz: string, hours: OrgSettings["businessHours"], minutes: number): Date {
  let t = new Date(Math.ceil(from.getTime() / MINUTE) * MINUTE);
  let remaining = minutes;
  let guard = 0;
  while (remaining > 0 && guard < SEARCH_LIMIT_MIN) {
    if (isBusinessOpen(t, tz, hours)) remaining--;
    t = new Date(t.getTime() + MINUTE);
    guard++;
  }
  return guard >= SEARCH_LIMIT_MIN ? new Date(from.getTime() + minutes * MINUTE) : t;
}

/** "today at 8:00 AM", "tomorrow at 8:00 AM" or "Monday at 9:00 AM". */
export function describeTime(target: Date, now: Date, tz: string): string {
  const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, dateStyle: "short" }).format(d);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(target);
  const tomorrow = new Date(now.getTime() + 24 * 60 * MINUTE);
  if (dayKey(target) === dayKey(now)) return `today at ${time}`;
  if (dayKey(target) === dayKey(tomorrow)) return `tomorrow at ${time}`;
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long" }).format(target);
  return `${weekday} at ${time}`;
}

// ---------------------------------------------------------------------------
// Opt-out handling
// ---------------------------------------------------------------------------
const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT", "OPT OUT", "STOP ALL"]);
const START_WORDS = new Set(["START", "UNSTOP", "SUBSCRIBE"]);
const STOP_PHRASES = [
  /\b(stop|quit) (texting|messaging|contacting|sending)\b/i,
  /\b(do not|don'?t|dont) (text|message|contact)\b/i,
  /\bremove me\b/i,
  /\bunsubscribe\b/i,
  /\bleave me alone\b/i,
];

/** Returns "stop" for any opt-out request, keyword or plain language; "start" to resubscribe. */
export function parseOptOut(body: string): "stop" | "start" | null {
  const normalized = body.trim().toUpperCase().replace(/[^A-Z ]/g, "").replace(/\s+/g, " ").trim();
  if (STOP_WORDS.has(normalized)) return "stop";
  if (START_WORDS.has(normalized)) return "start";
  if (STOP_PHRASES.some((re) => re.test(body))) return "stop";
  return null;
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------
export function detectEmergency(text: string | null | undefined, keywords: string[]): boolean {
  return matchEmergency(text, keywords) !== null;
}

// "not", "non-", "isn't" … right before the urgent word, optionally with a filler such as "an" /
// "really": "not an emergency", "not urgent", "non-emergency", "isn't really urgent". Deliberately
// NOT "no" or "don't": a custom word "heat" must still match "no heat", and "I don't smell gas" is
// safer flagged than missed.
const NEGATED_BEFORE =
  /(?:^|[^a-z0-9'])(?:not|non|isn'?t|wasn'?t|aren'?t|ain'?t)(?:[\s-]+(?:a|an|the|really|real|true|actually|exactly|very|that|so|super))*[\s-]+$/;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The first urgent word found in the text, or null. Case-insensitive, whole words and phrases only
 * ("no ac" doesn't match "no access"), and a word that is simply negated doesn't count ("not an
 * emergency", "not urgent"). When in doubt it errs towards urgent: only a negation directly before
 * the word cancels it.
 */
export function matchEmergency(text: string | null | undefined, keywords: string[]): string | null {
  if (!text) return null;
  const t = text.toLowerCase().replace(/[‘’`]/g, "'");
  for (const raw of keywords) {
    const k = raw.trim().toLowerCase().replace(/[‘’`]/g, "'");
    if (!k) continue;
    const re = new RegExp(`(^|[^a-z0-9])(${escapeRe(k).replace(/\s+/g, "\\s+")})(?![a-z0-9])`, "g");
    for (let m = re.exec(t); m; m = re.exec(t)) {
      const start = m.index + m[1].length;
      if (!NEGATED_BEFORE.test(t.slice(Math.max(0, start - 40), start))) return raw.trim();
      re.lastIndex = start + 1;
    }
  }
  return null;
}

/** Cleans an urgent-word list: trimmed, lower-case, no blanks or duplicates, at most 60 words of 40 chars. */
export function cleanKeywords(words: string[]): string[] {
  const out: string[] = [];
  for (const w of words) {
    const k = w.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40);
    if (k && !out.includes(k)) out.push(k);
  }
  return out.slice(0, 60);
}

/** "Dana Whitfield <Dana@Example.com>" → { email: "dana@example.com", name: "Dana Whitfield" }. */
export function parseEmailAddress(raw: string | null | undefined): { email: string | null; name: string | null } {
  const s = (raw ?? "").trim();
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  const email = normalizeEmail(m ? m[2] : s);
  const name = m && m[1].trim() && !m[1].includes("@") ? m[1].trim() : null;
  return { email, name };
}

/**
 * Keeps only what the customer just wrote: cuts the quoted earlier conversation
 * ("On … wrote:", "-----Original Message-----", "From: …", "> …" lines) and a "-- " signature.
 */
export function stripQuotedReply(text: string | null | undefined): string {
  const lines = (text ?? "").replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const l = line.trim();
    if (/^On .{4,200}wrote:$/i.test(l) || /^-{2,}\s*Original Message/i.test(l) || /^From:\s.+/i.test(l) || l === "--" || l.startsWith(">")) break;
    out.push(line);
  }
  return out.join("\n").trim();
}

export function guessServiceType(text: string | null | undefined): ServiceType {
  const t = (text ?? "").toLowerCase();
  if (/\b(no heat|not heating|furnace (not|won'?t|isn'?t)|(furnace|heater|heat|boiler)( is)? out|heater (not|won'?t|broke)|heat pump not heating)\b/.test(t)) return "no_heat";
  if (/\b(no (ac|a\/c|air|cool)|not cooling|ac (not|won'?t|isn'?t|broke)|(ac|a\/c|air conditioner|air conditioning)( is)? out|warm air)\b/.test(t)) return "no_cool";
  if (/\b(replace|replacement|new (system|unit|furnace|ac)|install|estimate|quote)\b/.test(t)) return "replacement";
  if (/\b(tune[- ]?up|maintenance|service plan|check[- ]?up|annual)\b/.test(t)) return "maintenance";
  if (/\b(repair|broken|leak|noise|noisy|thermostat|not working)\b/.test(t)) return "repair";
  return "other";
}

// ---------------------------------------------------------------------------
// Templates and contact details
// ---------------------------------------------------------------------------
export function renderTemplate(tpl: string, vars: Record<string, string | number | null | undefined>): string {
  return tpl
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => {
      const v = vars[key];
      return v === null || v === undefined ? "" : String(v);
    })
    .replace(/ {2,}/g, " ")
    .trim();
}

export function firstName(name: string | null | undefined): string {
  const f = (name ?? "").trim().split(/\s+/)[0];
  return f ? f.charAt(0).toUpperCase() + f.slice(1) : "there";
}

/** Normalizes North American numbers to E.164; keeps numbers already in +E.164 form. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export function normalizeEmail(input: string | null | undefined): string | null {
  const e = (input ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

export { DAYS };

// ---------------------------------------------------------------------------
// Wall-clock times in the business's time zone (for task due dates)
// ---------------------------------------------------------------------------
function zoneOffsetMs(at: Date, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
  return wall - Math.floor(at.getTime() / 1000) * 1000;
}

/** "2026-12-10T14:00" read as local time in `tz` → the exact instant. Returns null for bad input. */
export function zonedInputToDate(value: string | null | undefined, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value ?? "");
  if (!m) return null;
  const asUtc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  // Two passes settle the offset across DST changes.
  let t = asUtc - zoneOffsetMs(new Date(asUtc), tz);
  t = asUtc - zoneOffsetMs(new Date(t), tz);
  return new Date(t);
}

/** An instant → "2026-12-10T14:00" in `tz` (the value a datetime-local input expects). */
export function dateToZonedInput(at: Date, tz: string): string {
  const local = new Date(at.getTime() + zoneOffsetMs(at, tz));
  return local.toISOString().slice(0, 16);
}

/**
 * A visit's arrival window in the business time zone, e.g. "Tue, Dec 12, 8–10 AM"
 * or "Tue, Dec 12, 11 AM–1 PM".
 */
export function fmtVisitWindow(startsAt: Date | string, endsAt: Date | string, tz: string): string {
  const s = new Date(startsAt);
  const e = new Date(endsAt);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(s);
  const part = (d: Date) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(d);
    const hour = p.find((x) => x.type === "hour")!.value;
    const minute = p.find((x) => x.type === "minute")!.value;
    const ap = p.find((x) => x.type === "dayPeriod")!.value.toUpperCase();
    return { t: minute === "00" ? hour : `${hour}:${minute}`, ap };
  };
  const a = part(s);
  const b = part(e);
  return a.ap === b.ap ? `${day}, ${a.t}\u2013${b.t} ${b.ap}` : `${day}, ${a.t} ${a.ap}\u2013${b.t} ${b.ap}`;
}

const DAY_ORDER: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Which day's on-call shift a moment belongs to: shifts run midday to midday (local time). */
export function onCallDay(date: Date, tz: string): Day {
  const { day, minutes } = localParts(date, tz);
  if (minutes >= 12 * 60) return day;
  return DAY_ORDER[(DAY_ORDER.indexOf(day) + 6) % 7];
}

/** The scheduled on-call person right now: a user id, null (nobody that day), or undefined (no schedule). */
export function scheduledOnCall(date: Date, tz: string, onCall: OrgSettings["onCall"]): string | null | undefined {
  if (!onCall.useSchedule) return undefined;
  return onCall.days[onCallDay(date, tz)] ?? null;
}

/** The lowest priced option on a quote ("from $X"), or null when nothing is priced. */
export function quoteLow(options: Array<{ amount: number | null }>): number | null {
  const xs = options.map((o) => o.amount).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return xs.length ? Math.min(...xs) : null;
}

/** The highest priced option on a quote, or null when nothing is priced. */
export function quoteHigh(options: Array<{ amount: number | null }>): number | null {
  const xs = options.map((o) => o.amount).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return xs.length ? Math.max(...xs) : null;
}

/**
 * A sent quote needs a nudge when the customer hasn't answered and nobody on the team has been in
 * touch for `nudgeDays` (counting from whichever is later: the quote going out or the last contact).
 */
export function quoteNeedsNudge(
  q: { status: string; sent_at: string | null; responded_at: string | null },
  lastContactAt: string | null,
  now: Date,
  nudgeDays: number,
): boolean {
  if (q.status !== "sent" || !q.sent_at || q.responded_at) return false;
  const from = lastContactAt && lastContactAt > q.sent_at ? lastContactAt : q.sent_at;
  return now.getTime() - new Date(from).getTime() >= nudgeDays * 86_400_000;
}
