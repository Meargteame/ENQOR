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
// Plain-language opt-outs. Each must be about texting/contacting *them*: "stop sending the tech
// tomorrow" or "do not contact my tenant" are requests about the job, not opt-outs (FIX-LIST B-1).
const STOP_PHRASES = [
  /\b(stop|quit) (texting|messaging)\b/i,
  /\b(stop|quit) contacting me\b/i,
  /\b(stop|quit) sending (me )?(texts|text messages|messages|these)\b/i,
  /\b(do not|don'?t|dont) (text|message)\b/i,
  /\b(do not|don'?t|dont) contact me\b/i,
  /\bno more (texts?|text messages|messages)\b/i,
  /\bunsubscribe\b/i,
  /\bleave me alone\b/i,
];

// "STOP" with nothing but politeness around it: "please stop", "stop it", "STOP STOP", "ok stop now thanks".
const JUST_STOP = /^(?:(?:PLEASE|PLS|PLZ|OK|OKAY|HI|HEY|HELLO|NO|JUST) )*STOP(?: (?:STOP|IT|THIS|THESE|NOW|ALREADY|PLEASE|PLS|PLZ|THANKS|THANK YOU))*$/;
// What else a message may say when one of its sentences is only "stop": "wrong number, stop". Anything
// else ("Stop, don't send the tech today") is about the job.
const STOP_COMPANY = /\b(wrong (number|person)|not interested|no thanks?( you)?|who is this|don'?t know you|spam|texts?|texting|messages?|messaging)\b/i;
// "Remove me", "take me off", "opt me out": an opt-out, unless it's a booking or a plan they mean.
const REMOVE_ME = /\b(?:remove me|(?:take|get) me off|opt(?:ing)? (?:me )?out)\b([\s\S]*)/i;
const TEXT_LIST = /\b(?:texts?|texting|sms|messages?|messaging|reminders?|notifications?|alerts?|updates?|offers?|(?:your|ur|this|mailing|contact|marketing) list)\b/i;
const BOOKING = /\b(?:appointments?|appt|schedule|slots?|visits?|estimate|maintenance|tune[- ]?up|plan|membership|wait(?:ing)?[- ]?list|service (?:call|agreement)|warranty)\b/i;
const BOOKED_TIME = /^\s*(?:from|off|for)\s+(?:the |my |your )?(?:\d|today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|morning|afternoon)/i;

/** When it's unclear, it's an opt-out: texting someone who asked us not to is the worse mistake. */
function isRemoveMe(body: string): boolean {
  const m = body.match(REMOVE_ME);
  if (!m) return false;
  const from = m[1].split(/[.,;!?\n]/)[0]; // what they want off: the rest of that sentence only
  if (TEXT_LIST.test(from)) return true;
  if (BOOKING.test(from) || BOOKED_TIME.test(from)) return false;
  // "Take me off" on its own needs a list: "take me off the 2 pm", "get me off hold".
  return !/^(take|get)/i.test(m[0]) || /\blist\b/i.test(from);
}

function hasStopSentence(body: string): boolean {
  const parts = body.split(/[.,;:!?\n]+/).map((p) => p.trim()).filter(Boolean);
  const rest = parts.filter((p) => !JUST_STOP.test(normalizeKeyword(p)));
  return rest.length < parts.length && rest.every((p) => STOP_COMPANY.test(p) || /^(please|pls|thanks|thank you|ok|no|nope|hi|hello)$/i.test(p));
}

const normalizeKeyword = (body: string) => body.trim().toUpperCase().replace(/[^A-Z ]/g, "").replace(/\s+/g, " ").trim();

/** Returns "stop" for any opt-out request, keyword or plain language; "start" to resubscribe. */
export function parseOptOut(body: string): "stop" | "start" | null {
  const normalized = normalizeKeyword(body);
  if (STOP_WORDS.has(normalized)) return "stop";
  if (START_WORDS.has(normalized)) return "start";
  const text = body.replace(/[‘’`]/g, "'");
  if (STOP_PHRASES.some((re) => re.test(text)) || hasStopSentence(text) || isRemoveMe(text)) return "stop";
  return null;
}

const HELP_WORDS = new Set(["HELP", "INFO"]);

/**
 * "HELP" / "INFO" on its own (FIX-LIST A-4). Twilio answers these itself with the help message set
 * in the Messaging Service, so ENQOR must not reply too, and must not turn them into leads.
 */
export function isHelpKeyword(body: string): boolean {
  return HELP_WORDS.has(normalizeKeyword(body));
}

/** The whole message is just an opt-out keyword ("STOP", "cancel"), with nothing else to read. */
export function isBareStopKeyword(body: string): boolean {
  return STOP_WORDS.has(normalizeKeyword(body));
}

/**
 * Nothing in the message but the request to stop ("please stop", "wrong number, stop"). Unlike a bare
 * keyword, Twilio doesn't answer or block these, so ENQOR confirms them; but there's no enquiry in them.
 */
export function isOnlyStopRequest(body: string): boolean {
  return isBareStopKeyword(body) || hasStopSentence(body.replace(/[‘’`]/g, "'"));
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
  /(?:^|[^a-z0-9'])(?:not|non|nothing|isn'?t|wasn'?t|aren'?t|ain'?t)(?:[\s-]+(?:a|an|the|really|real|true|actually|exactly|very|that|so|super|too|all))*[\s-]+$/;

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

// Heating or cooling that has stopped, said any of the usual ways: "furnace died", "heater stopped
// working", "AC is down", "heat went out", "furnace won't turn on".
const STOPPED =
  "(?:(?:'s| is| has| just| completely| totally| suddenly| went| gave)*(?: (?:out(?! of (?:warranty|date|stock))|died|dead|down|quit|broke|broken|busted|not working|not turning on|stopped(?! by)))|(?: just| still)*(?: (?:isn'?t|won'?t|ain'?t|doesn'?t|not|will not|is not)) (?:work|working|turn|turning|come|coming|start|starting|kick|kicking|run|running|heat|heating|cool|cooling|blow|blowing|light|ignite))(?![a-z0-9])";
const HEAT_STOPPED = new RegExp(`(?<![a-z0-9])(?:furnace|heater|heating|heat pump|heat|boiler)${STOPPED}`);
const COOL_STOPPED = new RegExp(`(?<![a-z0-9])(?:a\\/c|a\\.c\\.|ac|air conditioner|air conditioning|central air|cooling)(?: unit| system)?${STOPPED}`);
const plain = (text: string | null | undefined) => (text ?? "").toLowerCase().replace(/[‘’`]/g, "'").replace(/\s+/g, " ");

/**
 * Why a message is urgent, or null: one of the business's urgent words, or heating or cooling that
 * has stopped. Used everywhere a customer's words arrive (forms, texts, emails, voicemails), so the
 * same sentence is urgent whichever way it comes in.
 */
export function urgentReason(text: string | null | undefined, keywords: string[]): string | null {
  const t = plain(text);
  return matchEmergency(text, keywords) ?? t.match(HEAT_STOPPED)?.[0] ?? t.match(COOL_STOPPED)?.[0] ?? null;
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
  const t = plain(text);
  if (/\b(no heat|not heating|furnace (not|won'?t|isn'?t)|(furnace|heater|heat|boiler)( is)? out(?! of (?:warranty|date|stock))|heater (not|won'?t|broke)|heat pump not heating)\b/.test(t) || HEAT_STOPPED.test(t)) return "no_heat";
  if (/\b(no (ac|a\/c|air|cool)|not cooling|ac (not|won'?t|isn'?t|broke)|(ac|a\/c|air conditioner|air conditioning)( is)? out(?! of (?:warranty|date|stock))|warm air)\b/.test(t) || COOL_STOPPED.test(t)) return "no_cool";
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
/** Matches a trailing extension: "ext 3", "ext. 12", "extension 4", "x12", "#5" (FIX-LIST L-2). */
const EXTENSION = /\s*[,;]?\s*(?:ext\.?|extension|x|#)\s*(\d{1,6})\s*$/i;

/** The extension typed after a phone number, if any. normalizePhone drops it so the number itself still works. */
export function phoneExtension(input: string | null | undefined): string | null {
  if (!input || !/\d{7}/.test(input.replace(/\D/g, ""))) return null;
  return input.trim().match(EXTENSION)?.[1] ?? null;
}

export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const trimmed = input.trim().replace(EXTENSION, "");
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

/**
 * +1 area codes outside the US and Canada (the Caribbean and Bermuda). They share the +1 prefix
 * but are billed as international, and they're a favourite target for SMS pumping fraud.
 * US territories (Puerto Rico, USVI, Guam, Northern Marianas, American Samoa) are left in.
 */
const NON_US_CA_AREA_CODES = new Set([
  "242", "246", "264", "268", "284", "345", "441", "473", "649", "658", "664",
  "721", "758", "767", "784", "809", "829", "849", "868", "869", "876",
]);

/**
 * ENQOR only texts US and Canadian numbers (FIX-LIST S-4). Anything else, whether it came from a
 * web form, an API call or a spoofed caller ID, is refused before it can cost the business money.
 */
export function isTextableNumber(e164: string | null | undefined): boolean {
  if (!e164) return false;
  const m = /^\+1([2-9]\d{2})\d{7}$/.exec(e164);
  return !!m && !NON_US_CA_AREA_CODES.has(m[1]);
}

/**
 * A customer's name goes into texts ("Hi {{first_name}}…") and staff alerts, so a name can't be
 * used to smuggle a link into a message sent from the business's own number (FIX-LIST S-4).
 */
const LINK_TLDS = new Set([
  "com", "net", "org", "io", "co", "ly", "me", "us", "ca", "info", "biz", "xyz", "link", "click", "top", "site", "online",
  "app", "dev", "ru", "cn", "tk", "gl", "gg", "to", "cc", "ws", "su", "ml", "ga", "cf", "gq", "pw", "shop", "store",
  "live", "life", "win", "bid", "vip", "icu", "buzz", "cam", "loan", "work", "ai", "tv", "uk", "de", "fr", "in",
]);

export function cleanName(input: string | null | undefined): string | null {
  if (!input) return null;
  const cleaned = input
    .replace(/\b(?:https?:\/\/|www\.)\S*/gi, " ")
    // Bare domains ("bit.ly/x", "evil.com"), but not names like "St.John".
    .replace(/\b[\w-]+(?:\.[\w-]+)*\.([a-z]{2,24})\b(?:\/\S*)?/gi, (m, tld: string) => (LINK_TLDS.has(tld.toLowerCase()) ? " " : m))
    .replace(/[<>{}[\]\\|^`]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned || null;
}

/** "+15125550100" → "(512) 555-0100" for text in messages; anything else unchanged. */
export function formatUsPhone(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

// Twilio's stand-in numbers for withheld / unknown caller ID.
const ANONYMOUS_NUMBERS = new Set(["+266696687", "+7378742833", "+2562533", "+8656696", "+86282452253"]);

/**
 * The caller hid their number ("Anonymous", "Restricted", or one of Twilio's stand-in numbers).
 * There's nobody to text back, and every such call must not merge into one lead (FIX-LIST B-5).
 */
export function isWithheldNumber(raw: string | null | undefined): boolean {
  const n = normalizePhone(raw);
  return !n || ANONYMOUS_NUMBERS.has(n);
}

export function normalizeEmail(input: string | null | undefined): string | null {
  const e = (input ?? "").trim().toLowerCase();
  // No commas, quotes, brackets or backslashes: they never appear in a real address and are
  // what a crafted "email" would need to change a database filter (FIX-LIST S-5).
  return /^[^\s@,;:()<>[\]"'\\]+@[^\s@,;:()<>[\]"'\\]+\.[^\s@,;:()<>[\]"'\\]+$/.test(e) ? e : null;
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

/**
 * Checks a "Name <address>" or bare address typed as a business's email sender. Returns the cleaned
 * value, or null when it isn't a usable sender (FIX-LIST L-7).
 */
export function cleanEmailSender(raw: string | null | undefined): string | null {
  const { email, name } = parseEmailAddress(raw);
  if (!email) return null;
  const display = name?.replace(/["<>\r\n]/g, "").trim().slice(0, 80);
  return display ? `${display} <${email}>` : email;
}

/**
 * Who customer emails come from. A business without its own sender gets its name on ENQOR's
 * address ("Rivera Heating <alerts@enqor.site>"), not "ENQOR" (FIX-LIST L-8).
 */
export function customerEmailSender(org: { name: string; email_from: string | null }, platformFrom: string): string {
  const own = cleanEmailSender(org.email_from);
  if (own) return own;
  const address = parseEmailAddress(platformFrom).email;
  const name = org.name.replace(/["<>\r\n]/g, "").trim().slice(0, 80);
  return address && name ? `${name} <${address}>` : platformFrom;
}
