/**
 * ENQOR's plans: prices, features, refund promise, support and steps. Every public page, the client's setup
 * screen and the sales emails read it from here, so a change is made once.
 * Refund promise, support and steps agreed by the owner on 2026-12-22; the three plans on 2026-12-30.
 *
 * No server-only imports: pages, client components and tests all use this file.
 */
export const OFFER = {
  name: "ENQOR, done for you",
  /** The Growth plan, which the sales emails quote. US dollars a month, one location. Phone costs are included. No setup fee. */
  monthly: 299,
  /** Each extra location on Growth or Pro, US dollars a month. */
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
export const EXTRA_LOCATION_LINE = `On Growth and Pro, each extra location is ${usd(OFFER.extraLocation)} a month.`;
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
  { title: "Pay for the first month", when: "2 minutes", detail: "We send you an invoice for the plan you picked. There's no setup fee and no contract." },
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

export type PlanId = "starter" | "growth" | "pro";
export type Plan = { id: PlanId; name: string; forWhom: string; monthly: number; calls: number; team: string; adds?: string; features: Array<[title: string, detail: string]> };

/** Paying for a year costs this many months. */
export const YEARLY_MONTHS = 10;

/**
 * What each plan has. ENQOR doesn't switch features off by plan yet: every account has all of them, so
 * the call and team limits are kept by hand.
 */
export const PLANS: Plan[] = [
  {
    id: "starter", name: "Starter", monthly: 199, calls: 75, team: "3 people",
    forWhom: "For small shops that want every missed call caught.",
    features: [
      ["Missed-call text-back", "Callers on mobiles get a text from your business name within seconds"],
      ["Voicemail, written out", "Your team can read it or play it"],
      ["One inbox", "Missed calls, texts, emails and website forms together"],
      ["A “Text us” button", "For your website. Visitors leave a number and the conversation goes on by text"],
      ["Urgent jobs first", "No heat, no cooling and gas smell go to the top, at any hour"],
      ["A clock on every callback", "A reminder when it's late, and 30 minutes later it goes to you"],
      ["Monday results email", "Missed calls, how many were reached, and the jobs booked"],
    ],
  },
  {
    id: "growth", name: "Growth", monthly: OFFER.monthly, calls: 200, team: "Your whole team", adds: "Everything in Starter, plus",
    forWhom: "For shops that also want more of those calls to become booked jobs.",
    features: [
      ["Automatic follow-ups", "For customers who said texts are OK. They stop when someone replies"],
      ["Quotes they accept online", "Up to three options on one private page, with follow-ups"],
      ["Booking by text and online", "Callers pick a time from the ones you set aside"],
      ["Schedule and “On my way” texts", "Visits by day, with a text when your technician leaves"],
      ["Review requests", "One message after each finished visit, with your own review link"],
      ["On-call schedule", "Who gets urgent calls each day, and who is next if they don't answer"],
      ["Housecall Pro and Jobber", "New leads go in by themselves"],
    ],
  },
  {
    id: "pro", name: "Pro", monthly: 499, calls: 400, team: "Your whole team", adds: "Everything in Growth, plus",
    forWhom: "For busy shops with past customers to win back and ads to measure.",
    features: [
      ["Win-back texts", "To past customers who agreed to marketing texts, with the jobs each one brought"],
      ["Maintenance plans", "Who is on a plan, whose tune-up is due, and a reminder text for each"],
      ["Ad tracking", "A phone number for each ad, and what each booked job cost you"],
      ["Leads from other sites", "New-lead emails from Google, Angi, Thumbtack and Yelp become leads"],
    ],
  },
];
export const planOf = (id: unknown) => PLANS.find((p) => p.id === id);
export const yearlyTotal = (p: Plan) => p.monthly * YEARLY_MONTHS;
/** What a yearly payment comes to per month, to the nearest dollar. */
export const yearlyPerMonth = (p: Plan) => Math.round(yearlyTotal(p) / 12);
export const FROM_LINE = `From ${usd(Math.min(...PLANS.map((p) => p.monthly)))} a month`;
/** "Starter is $199, Growth is $299 and Pro is $499" */
export const PLAN_PRICES = PLANS.map((p) => `${p.name} is ${usd(p.monthly)}`).join(", ").replace(/, (?=[^,]*$)/, " and ");

/** The CRM remembers the chosen plan as a tag, so no database change is needed. */
export const planTag = (p: Plan, yearly: boolean) => `${p.name} plan, ${yearly ? "paid yearly" : "paid monthly"}`;
/** The first invoice for a company: its own price, or a whole year when that's what it chose. */
export function firstInvoice(c: { price: number | null; tags: string | null }): { amount: number; covers: string } {
  const year = PLANS.find((p) => c.tags?.includes(planTag(p, true)));
  // Their own price wins: one the operator changed by hand is no longer the list price.
  if (year && (c.price === null || c.price === yearlyPerMonth(year))) return { amount: yearlyTotal(year), covers: "the first year" };
  return { amount: c.price ?? OFFER.monthly, covers: "the first month" };
}

export const EVERY_PLAN: Array<[title: string, detail: string]> = [
  ["Set up for you", "Your number, hours, team, urgent words and messages, and the texting registration paperwork"],
  ["Calls and texts included", "Your ENQOR number, the calls, the texts and the carrier registration"],
  ["Support, 24/7", "A person replies within one hour. Tell us what to change and we do it"],
  ["No contract", "Month to month, with no setup fee. Or pay yearly and get two months free"],
];

export const NOT_INCLUDED: string[] = [
  "Answering calls live, by a person or by AI",
  "Writing visits into Google Calendar, Jobber or Housecall Pro. They're on ENQOR's own schedule",
  "Emergency dispatch: keep your own on-call phone as the first line",
  "Running your ads or building your website",
  "Texting bought lists, or anyone who hasn't contacted you",
];

/** Starting numbers for both calculators, on the low side so the first figure isn't a boast. */
export const CALC_DEFAULTS = { callsPerWeek: 10, jobValue: 400, sharePct: 30 } as const;
