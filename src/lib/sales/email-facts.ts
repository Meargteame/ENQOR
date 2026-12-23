/**
 * Reads the few things worth mentioning in a first email out of a company's own web pages, by fixed
 * rules: hours, emergency service, since when, towns, the owner's name. Pure logic, no AI, no cost.
 * Every fact keeps the words it came from and the page, so the operator can check it in one look.
 */
import { siteHost } from "./contact";
import type { SitePage } from "./website";

export type FactKind = "hours" | "weekend" | "emergency" | "since" | "generation" | "towns" | "owner" | "answered" | "texting" | "read";
export type Fact = { kind: FactKind; say: string; quote: string; url: string };
/** What the rules found, ready for sentences. Everything is optional: many sites say very little. */
export type Found = {
  facts: Fact[];
  opens?: string; closes?: string; closedDays?: "weekends" | "Sundays";
  emergency?: "24/7" | "7-day" | "after-hours";
  since?: number; towns?: { count: number; first: string; last: string };
  owner?: string;
  /** They already have people answering around the clock, or already text: ENQOR is a weaker fit. */
  answered?: boolean; texting?: boolean;
};

const DAY = { mon: "mon(?:day)?s?\\.?", fri: "fri(?:day)?s?\\.?", sat: "sat(?:urday)?s?\\.?", sun: "sun(?:day)?s?\\.?" };
const TO = "\\s*(?:-|–|—|to|thru|through|until|till)\\s*";
const TIME = "(\\d{1,2})(?::(\\d{2}))?\\s*([ap])\\.?\\s?m\\.?";
const HOURS = new RegExp(`\\b${DAY.mon}${TO}${DAY.fri}\\s*[:,|]?\\s*${TIME}${TO}${TIME}`, "i");
const WEEKEND_CLOSED = new RegExp(`\\b${DAY.sat}\\s*(?:-|–|—|&|and|to)\\s*${DAY.sun}\\s*[:,|-]?\\s*closed\\b`, "i");
const SAT_CLOSED = new RegExp(`\\b${DAY.sat}\\s*[:,|-]?\\s*closed\\b`, "i");
const SUN_CLOSED = new RegExp(`\\b${DAY.sun}\\s*[:,|-]?\\s*closed\\b`, "i");
const EMERGENCY: Array<[RegExp, NonNullable<Found["emergency"]>]> = [
  [/\b24\s*\/\s*7\b[^.\n]{0,30}\b(?:emergency|service|repairs?)\b|\b(?:emergency|service|repairs?)\b[^.\n]{0,30}\b24\s*\/\s*7\b|\b24[\s-]*hours?\b[^.\n]{0,20}\b(?:emergency|service|repairs?)\b/i, "24/7"],
  [/\b(?:7|seven)[\s-]*days?\b[^.\n]{0,20}\bemergency\b[^.\n]{0,20}\bservice\b/i, "7-day"],
  [/\bafter[\s-]*hours?\b[^.\n]{0,20}\b(?:emergency|service)\b/i, "after-hours"],
];
const YEAR = "((?:19[3-9]|20[0-2])\\d)";
const FOUNDED = new RegExp(`\\b(?:(?:year\\s+)?(?:established|founded|started|opened)|in business since|family[- ]owned(?: and operated)? since)\\b[^\\n!?]{0,60}?\\b${YEAR}\\b`, "gi");
const SINCE = new RegExp(`\\bsince\\s+${YEAR}\\b`, "gi");
/** "Since 1972" is often one person's career, a brand they sell or a member's date, not the company's. */
const NOT_THE_COMPANY = /\b(?:he|she|his|her|him|worked|been with|been in|dealer|label|member|certified|accredited|customers?|clients?|homeowners?|using|used|employee|technician|owner|manager)\b/i;
const GENERATION = /\b(second|third|fourth|fifth|2nd|3rd|4th|5th)[\s-]+generation\b/i;
const ANSWERED = /\blive\s+(?:call cent(?:er|re)|answering|operators?|person|agents?)\b|\banswering service\b|\bdispatch(?:ers?)?(?:\s+cent(?:er|re))?\b[^.\n]{0,50}\b(?:24\s*\/\s*7|day and night|around the clock)\b|\bphones?(?:\s+lines?)?\s+(?:are|is)\s+(?:open|answered)\s+24\b/i;
const TEXTING = /\btext\s+us\b|\bcall\s+or\s+text\b|\btext\s+or\s+call\b/i;

const clock = (h: string, m: string | undefined, ap: string) => `${Number(h)}${m && m !== "00" ? `:${m}` : ""} ${ap.toUpperCase()}M`;
/** The matched words with a little around them, cut at line ends so it reads like the page. */
function quoteAt(text: string, at: number, len: number): string {
  let a = at, b = at + len;
  while (a > 0 && text[a - 1] !== "\n" && at - a < 60) a--;
  while (b < text.length && text[b] !== "\n" && b - at - len < 60) b++;
  if (a > 0 && text[a - 1] !== "\n") a = text.indexOf(" ", a) + 1 || a;
  if (b < text.length && text[b] !== "\n") b = Math.max(at + len, text.lastIndexOf(" ", b));
  return text.slice(a, b).replace(/\s*\n\s*/g, " ").trim().slice(0, 200);
}

const STATE = "(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])";
const TOWN = new RegExp(`((?:St\\.|[A-Z][A-Za-z'’.]*)(?:[ -][A-Z][A-Za-z'’.]*){0,3}),\\s*(${STATE})\\b`, "g");
/** The company's own start year. "Founded in" beats a bare "since"; of several bare ones, only an agreed year counts. */
export function startYear(text: string, year: number): { year: number; sure: boolean; at: number; len: number } | null {
  const ok = (y: string) => Number(y) < year - 1;
  const line = (at: number) => text.slice(Math.max(text.lastIndexOf("\n", at), Math.max(text.lastIndexOf(". ", at), text.lastIndexOf("! ", at))) + 1, at);
  for (const m of text.matchAll(FOUNDED)) if (ok(m[1]) && !/\b(?:association|program|city|town|county)\b/i.test(m[0])) return { year: Number(m[1]), sure: true, at: m.index!, len: m[0].length };
  const bare = [...text.matchAll(SINCE)].filter((m) => ok(m[1]) && !NOT_THE_COMPANY.test(line(m.index!)));
  return bare.length && new Set(bare.map((m) => m[1])).size === 1 ? { year: Number(bare[0][1]), sure: false, at: bare[0].index!, len: bare[0][0].length } : null;
}

/** The longest list of "Town, ST" with only separators between them. One address is not a list. */
export function townList(text: string): { towns: string[]; at: number; len: number } | null {
  let best: { towns: string[]; at: number; len: number } | null = null;
  let run: { towns: string[]; at: number; end: number } | null = null;
  const keep = () => { if (run && (!best || run.towns.length > best.towns.length)) best = { towns: run.towns, at: run.at, len: run.end - run.at }; };
  for (const m of text.matchAll(TOWN)) {
    const at = m.index!;
    if (run && /^[\s|,•·*;/-]{0,8}(?:and\s+)?$/.test(text.slice(run.end, at))) { if (!run.towns.includes(m[1])) run.towns.push(m[1]); run.end = at + m[0].length; }
    else { keep(); run = { towns: [m[1]], at, end: at + m[0].length }; }
  }
  keep();
  return best && (best as { towns: string[] }).towns.length >= 4 ? best : null;
}

const NOT_A_NAME = /\b(heating|cooling|air|hvac|plumbing|service|services|company|inc|llc|our|team|meet|the|about|contact|home|comfort|customer|office|general|vice|sales|project|family|free|new|call|request|owned|locally)\b/i;
const isName = (s: string) => /^[A-Z][a-z'’.-]+(?: [A-Z][A-Za-z'’.-]*){1,2}(?:,? (?:Jr|Sr|II|III)\.?)?$/.test(s) && !NOT_A_NAME.test(s);
/** Only a name their own site puts next to "Owner" or under a signed letter. Nobody named in a review. */
export function ownerName(text: string): { name: string; quote: string } | null {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const next = lines[i + 1] ?? "";
    if (isName(lines[i]) && /^(?:co-?)?(?:owner|founder|president)\b/i.test(next) && next.length < 60) return { name: lines[i], quote: `${lines[i]}, ${next}` };
    const m = lines[i].match(/^(?:owner|founder)s?\s*[:–—-]\s*(.+)$/i) ?? lines[i].match(/^(.+?)\s*[,–—|-]\s*(?:owner|founder)(?:\b.{0,30})?$/i);
    if (m && isName(m[1].trim())) return { name: m[1].trim(), quote: lines[i].slice(0, 120) };
    if (/^(?:sincerely|warm regards|best regards|regards)\s*,?$/i.test(lines[i]) && isName(next)) return { name: next, quote: `${lines[i]} ${next}` };
  }
  return null;
}

export function findFacts(pages: SitePage[], year = new Date().getUTCFullYear()): Found {
  const out: Found = { facts: [] };
  const add = (kind: FactKind, say: string, quote: string, url: string) => out.facts.push({ kind, say, quote, url });
  let started: { year: number; sure: boolean; quote: string; url: string } | null = null;
  for (const { url, text } of pages) {
    const find = (re: RegExp) => { const m = re.exec(text); return m ? { m, quote: quoteAt(text, m.index, m[0].length) } : null; };
    if (!out.closes) {
      const h = find(HOURS);
      if (h) {
        const [, h1, m1, a1, h2, m2, a2] = h.m;
        out.opens = clock(h1, m1, a1); out.closes = clock(h2, m2, a2);
        add("hours", `Open Monday to Friday, ${out.opens} to ${out.closes}`, h.quote, url);
      }
    }
    if (!out.closedDays) {
      const both = find(WEEKEND_CLOSED) ?? (SUN_CLOSED.test(text) ? find(SAT_CLOSED) : null);
      const w = both ?? find(SUN_CLOSED);
      if (w) { out.closedDays = both ? "weekends" : "Sundays"; add("weekend", `Closed on ${out.closedDays}`, w.quote, url); }
    }
    if (!out.emergency) for (const [re, kind] of EMERGENCY) {
      const e = find(re);
      if (e) { out.emergency = kind; add("emergency", `Offers ${kind} emergency service`, e.quote, url); break; }
    }
    const y = startYear(text, year);
    if (y && !started?.sure && (y.sure || !started)) started = { ...y, quote: quoteAt(text, y.at, y.len), url };
    if (!out.facts.some((f) => f.kind === "generation")) { const g = find(GENERATION); if (g) add("generation", `Family business, ${g.m[1].toLowerCase()} generation`, g.quote, url); }
    if (!out.towns) {
      const t = townList(text);
      if (t) { out.towns = { count: t.towns.length, first: t.towns[0], last: t.towns[t.towns.length - 1] }; add("towns", `Lists ${t.towns.length} towns, from ${out.towns.first} to ${out.towns.last}`, text.slice(t.at, t.at + t.len).replace(/\s+/g, " ").slice(0, 200), url); }
    }
    if (!out.owner) { const o = ownerName(text); if (o) { out.owner = o.name; add("owner", `${o.name} signs or is named as owner`, o.quote, url); } }
    if (!out.answered) { const a = find(ANSWERED); if (a) { out.answered = true; add("answered", "Says people answer their phones", a.quote, url); } }
    if (!out.texting) { const t = find(TEXTING); if (t) { out.texting = true; add("texting", "Already takes texts from customers", t.quote, url); } }
  }
  if (started) { out.since = started.year; add("since", `Started in ${started.year}`, started.quote, started.url); }
  return out;
}

/** "B&K Air" and bandkac.com are close enough; "Bell's Heating" and morrisheatingac.com are not. */
export function sameBusiness(name: string, host: string): boolean {
  const h = (siteHost(host) ?? host).split(".").slice(0, -1).join("").replace(/[^a-z0-9]/g, "");
  const generic = /^(heating|cooling|air|conditioning|hvac|plumbing|and|the|inc|llc|co|company|services?|mechanical|comfort|heat|electric|refrigeration)$/;
  const words = name.toLowerCase().replace(/&/g, " and ").replace(/['’.]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !generic.test(w));
  return words.length === 0 || words.some((w) => h.includes(w.slice(0, 6)));
}
