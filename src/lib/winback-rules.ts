/** Pure rules for win-back texts (no database, no network). */
import type { OrgSettings } from "@/lib/settings";
import { cleanName, firstName, isBusinessOpen, isQuietTime, localParts, renderTemplate } from "@/lib/workflows/rules";

export type CampaignStatus = "sending" | "paused" | "done" | "stopped";
export type Campaign = {
  id: string; org_id: string; name: string; body: string; months: number; per_day: number; status: CampaignStatus;
  pause_reason: string | null; total: number; registered_by: string; created_at: string; ended_at: string | null;
};
export type WinbackText = {
  id: string; org_id: string; campaign_id: string; customer_id: string; phone: string;
  status: "pending" | "sending" | "sent" | "failed" | "skipped"; reason: string | null; attempts: number;
  claimed_at: string | null; sent_at: string | null; provider_id: string | null; answer: "reply" | "no" | "stop" | null; answered_at: string | null; created_at: string;
};
export type Stats = { waiting: number; sent: number; failed: number; skipped: number; replied: number; said_no: number; stopped: number; leads: number; booked: number; value: number };

export const DAY = 86_400_000;
/** Nobody gets two campaigns, or one in the middle of a job, within this many days. */
export const REST_DAYS = 30;
export const PER_DAY = [25, 50, 100, 200] as const;
export const MONTHS = [
  { months: 0, label: "Everyone who agreed" },
  { months: 6, label: "Not served for 6 months" },
  { months: 12, label: "Not served for a year" },
  { months: 24, label: "Not served for 2 years" },
] as const;

const STOP = "Reply STOP to opt out.";
export const MAX_BODY = 300;

export const STARTERS = [
  { name: "Tune-up", body: "Hi {{first_name}}, {{company}} here. It's time for your yearly tune-up. Reply YES and we'll call to book it." },
  { name: "Before winter", body: "Hi {{first_name}}, {{company}} here. Want your furnace checked before winter? Reply YES and we'll call you." },
  { name: "Before summer", body: "Hi {{first_name}}, {{company}} here. Want your AC checked before summer? Reply YES and we'll call you." },
  { name: "Checking in", body: "Hi {{first_name}}, {{company}} here. Is your heating and cooling running well? Reply here if you'd like a visit." },
];

/** The text one person gets. It always says who it's from and how to stop, whatever was typed. */
export function winbackText(body: string, company: string, name: string | null): string {
  let text = renderTemplate(body.replace(/\s+/g, " "), { company, first_name: firstName(cleanName(name)) });
  if (!text.toLowerCase().includes(company.toLowerCase())) text = `${company}: ${text}`;
  if (!/\breply stop\b/i.test(text)) text = `${text}${/[.!?]$/.test(text) ? "" : "."} ${STOP}`;
  return text;
}

/** What's wrong with a message, or null. */
export function bodyProblem(body: string): string | null {
  const t = body.trim();
  if (t.length < 15) return "Write the message first.";
  if (t.length > MAX_BODY) return `Keep the message under ${MAX_BODY} characters.`;
  const left = t.replace(/\{\{\s*(?:first_name|company)\s*\}\}/g, "");
  if (/[{}]/.test(left)) return "Only {{first_name}} and {{company}} can be filled in.";
  return null;
}

const GSM = /^[\n\r !"#$%&'()*+,\-./0-9:;<=>?@A-Z_a-z£¥èéùìòÇØøÅåΔΦΓΛΩΠΨΣΘΞÆæßÉ¤¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;
/** How many texts the phone company charges for. Emoji and curly quotes make a text cost more. */
export function smsParts(text: string): number {
  if (GSM.test(text)) {
    const n = text.length + (text.match(/[\^{}\\[~\]|€]/g)?.length ?? 0);
    return n <= 160 ? 1 : Math.ceil(n / 153);
  }
  return text.length <= 70 ? 1 : Math.ceil(text.length / 67);
}

/**
 * Win-back texts only go out while the office is open to answer, never on a Sunday, and never before 9 am or
 * after 8 pm, even if the business has set wider hours.
 */
export function mayTextNow(at: Date, tz: string, s: Pick<OrgSettings, "businessHours" | "quietHours">): boolean {
  const { day, minutes } = localParts(at, tz);
  return day !== "sun" && minutes >= 9 * 60 && minutes < 20 * 60 && isBusinessOpen(at, tz, s.businessHours) && !isQuietTime(at, tz, s.quietHours);
}

/** When the next one can go, or null when the opening hours leave no time for it. */
export function nextWinbackTime(from: Date, tz: string, s: Pick<OrgSettings, "businessHours" | "quietHours">): Date | null {
  if (mayTextNow(from, tz, s)) return from;
  const step = 5 * 60_000;
  let t = Math.ceil(from.getTime() / step) * step;
  for (let i = 0; i < (8 * DAY) / step; i++, t += step) if (mayTextNow(new Date(t), tz, s)) return new Date(t);
  return null;
}

/** Spread over about two hours, so the replies don't all land at once. */
export const perMinute = (perDay: number) => Math.max(1, Math.ceil(perDay / 120));

export const sameDay = (a: Date, b: Date, tz: string) => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, dateStyle: "short" });
  return f.format(a) === f.format(b);
};

/** Newest first: has something gone wrong with the number itself, rather than with a few people's phones? */
export function shouldPause(recent: Array<{ status: string; reason: string | null }>): boolean {
  const last = recent.slice(0, 20);
  if (last.some((r) => r.status === "failed" && /\b30034\b/.test(r.reason ?? ""))) return true;
  if (last.filter((r) => r.status === "failed" && /\b30007\b/.test(r.reason ?? "")).length >= 3) return true;
  const failed = last.filter((r) => r.status === "failed").length;
  return failed >= 5 && failed * 2 >= last.length;
}

const words = (body: string) => body.toLowerCase().replace(/[\u2018\u2019`']/g, "").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
const NO = new Set(["no", "nope", "nah", "no thanks", "no thank you", "no thx", "no ty", "not interested", "not interested thanks", "no not interested", "not now", "not now thanks", "not right now", "no not right now", "im good", "im good thanks", "no im good", "no im good thanks", "were good", "were good thanks", "no were good", "all good", "all good thanks", "not at this time", "no not at this time", "maybe later", "wrong number", "wrong person"]);
const YES = new Set(["yes", "y", "yes please", "yeah", "yep", "yup", "sure", "ok", "okay", "yes thanks", "yes thank you", "yes call me", "please", "please do", "sounds good", "sure thanks", "interested", "im interested", "yes im interested"]);
/** The whole reply is a plain no: nothing for the team to do. */
export const isPlainNo = (body: string) => NO.has(words(body));
export const isPlainYes = (body: string) => YES.has(words(body));
/** Someone else has this number now, so the yes on file isn't theirs. */
export const isWrongNumber = (body: string) => /^wrong (?:number|person)$/.test(words(body));
