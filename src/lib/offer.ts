/**
 * The one ENQOR plan: price, refund promise, support and steps. Every public page, the client's setup
 * screen and the sales emails read it from here, so a change is made once.
 * All values were agreed by the owner on 2026-12-22.
 *
 * No server-only imports: pages, client components and tests all use this file.
 */
export const OFFER = {
  name: "ENQOR, done for you",
  /** US dollars a month for one location, month to month. Phone costs are included. No setup fee. */
  monthly: 299,
  /** Each extra location, US dollars a month. */
  extraLocation: 149,
  /** The refund promise covers this many days from the day texting goes live. */
  guaranteeDays: 30,
  /** It applies only once this many missed calls from mobiles have come in, so the test is fair. */
  guaranteeMinCalls: 10,
  /** The public promise: a person replies within this many hours, day or night. (The owner's own aim is faster.) */
  replyWithinHours: 1,
} as const;

export const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

const COUNT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
export const word = (n: number) => COUNT_WORDS[n] ?? String(n);

export const PRICE_LINE = `${usd(OFFER.monthly)} a month`;
export const EXTRA_LOCATION_LINE = `Each extra location is ${usd(OFFER.extraLocation)} a month.`;
/**
 * True while each client's phone account has to be in the client's own name (docs/ONBOARDING.md, way A).
 * Then they need one call with us, and every page and email says so. Set it to false on the day ENQOR
 * holds the accounts (PHONE_ACCOUNTS=managed): the call disappears everywhere.
 */
export const CLIENT_HOLDS_PHONE_ACCOUNT: boolean = true;

export const NO_SETUP_FEE_LINE = "No setup fee, and phone costs are included.";
export const SUPPORT_LINE = "Support is 24/7. A person replies within one hour, day or night.";
export const GUARANTEE_SHORT = "If no missed caller texts back in your first month of texting, we refund your first month.";
/** The whole promise, with its one condition. Use this wherever someone decides to pay. */
export const GUARANTEE_LINE = `If at least ${OFFER.guaranteeMinCalls} calls from mobiles are missed in your first ${OFFER.guaranteeDays} days of texting and none of those callers replies, we refund your first month.`;

/** What the client does, start to finish. The site says this instead of "no setup". */
export const STEPS: Array<{ title: string; when: string; detail: string }> = [
  { title: "See it work", when: "2 minutes", detail: "Follow a missed call from the first ring to the booked job, on our home page. Then ask us anything." },
  { title: "Pay for the first month", when: "2 minutes", detail: `${usd(OFFER.monthly)}. We send you an invoice. There's no setup fee and no contract.` },
  { title: "Fill in one form", when: "About 5 minutes", detail: "Your business details, your hours and who gets urgent calls. We set up the number, the messages and the texting registration from it." },
  ...(CLIENT_HOLDS_PHONE_ACCOUNT
    ? [{ title: "One call with us", when: "About 20 minutes", detail: "Your phone account is opened in your company's name, so it's yours. We do it with you on a video call. The phone company bills you, and we take that amount off your next ENQOR invoice." }]
    : []),
  { title: "Turn on forwarding", when: "1 minute", detail: "One short code or setting on your business phone, so calls you don't answer come to us. You keep your number." },
];

/** When the second month is due, so nobody pays twice while carriers are still deciding. */
export const FIRST_PAYMENT_LINE = `Your first payment covers the setup, the wait for approval and your first ${OFFER.guaranteeDays} days of texting. The next one is due after that.`;

/** The same steps after payment, in a sentence. For answers and emails. */
export const YOUR_PART = CLIENT_HOLDS_PHONE_ACCOUNT
  ? "Fill in one form, about 5 minutes. Open your phone account with us on one video call, about 20 minutes. Then turn on forwarding on your business phone, about 1 minute."
  : "Fill in one form, about 5 minutes, and turn on forwarding on your business phone, about 1 minute.";
export const YOUR_TIME = CLIENT_HOLDS_PHONE_ACCOUNT ? "About half an hour in all, most of it on a call with us." : "Under 10 minutes in all.";

/** What happens after that, without the client. */
export const WAIT_LINE =
  "Missed calls and voicemails are caught from the day forwarding is on. Texting starts once US phone carriers approve your business, usually one to three weeks later.";

export const INCLUDED: Array<[title: string, detail: string]> = [
  ["We do the setup", "Your number, hours, team, urgent words and messages, and the texting registration paperwork"],
  ["Missed-call text-back", "Callers on mobiles get a text from your business name within seconds"],
  ["Texts and website forms too", "Each one becomes a lead with a reply already sent"],
  ["Voicemail, written out", "Callers can leave a message, and your team can read it"],
  ["Urgent jobs first", "No heat, no cooling and gas smell go to the top, at any hour"],
  ["A clock on every callback", "15 open minutes, or 10 for urgent jobs. Then a reminder, and 30 minutes later it goes to you"],
  ["Quote follow-up", "Text, email and text over 7 days, for customers who said texts are OK"],
  ["Visits booked by text", "Callers can pick a time from the ones you set aside. On if you want it"],
  ["Review requests", "One message after each finished visit, with your own review link. On if you want it"],
  ["A “Text us” button", "For your website. Visitors leave a number and the conversation goes on by text"],
  ["Your whole team", "No limit on people. New leads can go into Housecall Pro or Jobber"],
  ["Monday results email", "Missed calls, how many were reached, how fast, and the jobs booked"],
  ["Support, 24/7", "A person replies within one hour. Tell us what to change and we do it"],
];

export const NOT_INCLUDED: string[] = [
  "Answering calls live, by a person or by AI",
  "Writing visits into Google Calendar, Jobber or Housecall Pro. They're on ENQOR's own schedule",
  "Emergency dispatch: keep your own on-call phone as the first line",
  "Ads, websites or marketing texts",
  "Texting bought lists, or anyone who hasn't contacted you",
];

/** Starting numbers for both calculators, on the low side so the first figure isn't a boast. */
export const CALC_DEFAULTS = { callsPerWeek: 10, jobValue: 400, sharePct: 30 } as const;
