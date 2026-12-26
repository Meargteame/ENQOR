/**
 * Pure rules for asking a caller for details by text (no database, no network): what their message
 * already tells us, what to ask next, and how the texts read. Fixed words, so it costs nothing beyond the
 * texts and never makes up an answer.
 */
import { cleanName } from "./rules";

export type Ask = "problem" | "address" | "name";

const plain = (body: string) => body.replace(/[\u2018\u2019`]/g, "'").replace(/\s+/g, " ").trim();
const bare = (body: string) => plain(body).toLowerCase().replace(/[.!,)(]+/g, " ").replace(/\s+/g, " ").trim();

const GREETING = /^(?:hi|hey|hello|yes|yeah|yep|ok|okay|sure|please|help|thanks|thank you|good (?:morning|afternoon|evening)|there|again|sorry|i|we|you|just|called|tried|was|were|calling|to|got|your|a|the|text|message|missed|need|want|some|service|with|something|can|could|for|my|house|home|hvac|unit|system|this|is|about|back|today|now|asap|get|someone|come|out|me|us|hear|from|looking|hoping|would|like|and|on|in|at|it|need|needed)$/;

/** They'd rather talk, or are asking whether anyone is there: a person takes over. */
export const wantsPerson = (body: string) =>
  /\b(?:call me|call back|give (?:me|us) a (?:call|ring)|phone me|(?:talk|speak) (?:to|with)|real person|human|a person|someone there|(?:are you|is this) (?:a )?(?:ro)?bot|(?:is this|are you) (?:automated|ai))\b/i.test(plain(body));

/** Wrong numbers, sales calls and work that's no longer needed: nothing to ask about. */
export const notAJob = (body: string) =>
  /\b(?:wrong (?:number|person)|who is this|who'?s this|not interested|no thanks?(?: you)?|never ?mind|nvm|(?:already|got it|it'?s|been) (?:fixed|sorted|handled|taken care of)|found (?:someone|somebody|another)|(?:went|going) with (?:someone|another)|don'?t need|no longer need|spam|didn'?t call|did not call|by (?:mistake|accident)|pocket dial|butt dial|marketing|seo|your (?:invoice|website|google listing))\b/i.test(plain(body));

const STREET = "(?:st|street|ave?|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|ct|court|cir|circle|pl|place|ter|terrace|trl|trail|pkwy|parkway|hwy|highway|way|loop|cove|cv|square|pike|xing|crossing)";
const NOT_A_STREET = /^\d+[a-z]?\s+(?:am|pm|units?|years?|yrs?|days?|weeks?|months?|hours?|hrs?|minutes?|mins?|times?|tons?|degrees?|stor(?:y|ies)|floors?|people|kids|bed(?:room)?s?|bath(?:room)?s?|zones?|cars?|ft|feet|foot|inch(?:es)?|sq|seer|gal(?:lons?)?|btus?|percent|more|of|or|and|is|works?|o'?clock)\b/i;
/** "3 vents on Pine St": the number belongs to something else. */
const TWO_THINGS = /\s(?:on|at|near|the|my|is|are|and|for|in|to|by|off)\s/i;
const ADDRESS = new RegExp(`\\b\\d{1,6}[a-z]?\\s+(?:(?:[nsew]{1,2}\\.?|north|south|east|west)\\s+)?(?:(?:[a-z][a-z.'-]*|\\d+(?:st|nd|rd|th))\\s+){1,4}?${STREET}\\b\\.?(?:,?\\s*(?:apt|unit|suite|ste|#)\\.?\\s*[a-z0-9-]+)?`, "gi");

/** A street address inside a longer message ("AC is leaking at 12 Oak St"), or null. Strict: it needs a street word. */
export function findAddress(body: string): string | null {
  for (const m of plain(body).matchAll(ADDRESS)) if (!NOT_A_STREET.test(m[0]) && !TWO_THINGS.test(m[0])) return m[0].replace(/[\s,]+$/, "");
  return null;
}

/** What they need, in their own words, or null for "hi", "yes please", "I need service" and the like. */
export function findProblem(body: string, address: string | null = findAddress(body)): string | null {
  const text = plain(body);
  const rest = (address ? text.replace(address, " ") : text).replace(/\s+/g, " ").replace(/^[\s,.;:-]+|(?:[\s,.;:-]+(?:at|my address is|address is|address))?[\s,.;:-]+$/gi, "").trim();
  const left = bare(rest).split(" ").filter((w) => w && !GREETING.test(w) && /[a-z]{2,}/.test(w));
  return left.length ? rest.slice(0, 300) : null;
}

const NOT_A_NAME = new Set("yes no yeah yep nope ok okay sure thanks thank you why what who when where how hi hello hey please call me soon asap now today tomorrow none same as before the is it my not".split(" "));

/** The reply to "What name should we ask for?", or null when it doesn't read as a name. */
export function parseName(body: string): string | null {
  const t = plain(body)
    .replace(/^(?:(?:hi|hello|hey|yes|ok|okay|sure|thanks)[\s,.!]+)*/i, "")
    .replace(/^(?:it'?s|this is|my name is|the name is|name is|name'?s|i'?m|i am|ask for|just)[\s,:]+/i, "")
    .replace(/[\s,.!]+(?:thanks|thank you|please|thx)?[\s,.!]*$/i, "")
    .trim();
  if (!/^[\p{L}][\p{L}.' -]{0,40}$/u.test(t)) return null;
  const words = t.split(" ");
  if (words.length > 4 || words.some((w) => NOT_A_NAME.has(w.toLowerCase().replace(/[^a-z]/g, "")))) return null;
  return cleanName(t);
}

const STOP = "Reply STOP to opt out.";
const EXAMPLES = 'For example, "AC is leaking" or "yearly tune-up".';

/** The question for one missing detail. `opening` when it answers their first message, `again` when we couldn't read the last answer. */
export function askText(o: { company: string; ask: Ask; opening?: boolean; again?: boolean; urgent?: boolean }): string {
  if (o.urgent) return `${o.company}: we've marked this as urgent and alerted our team. What address is this for? If you smell gas, leave the home and call 911 or your gas utility. ${STOP}`;
  const q =
    o.ask === "problem"
      ? `thanks for getting back to us. What do you need help with? ${EXAMPLES}`
      : o.ask === "address"
        ? o.again
          ? "thanks. What's the street address, with the house number?"
          : "thanks, we've got that. What address is this for?"
        : "thank you. What name should we ask for?";
  return `${o.company}: ${q} ${STOP}`;
}

/** The last text. `when` is "shortly" or the next opening time. */
export function closingText(o: { company: string; firstName: string | null; when: string; urgent: boolean; complete: boolean }): string {
  const thanks = o.firstName ? `thanks, ${o.firstName}.` : "thank you.";
  if (o.urgent) return `${o.company}: ${thanks} Our team has your message and will call you as soon as they can. ${STOP}`;
  return `${o.company}: ${thanks} ${o.complete ? "That's all we need." : "Our team has your message."} We'll call you ${o.when}. ${STOP}`;
}
