/**
 * Text of the public legal pages: /privacy, /terms, /sms-terms, /refunds.
 *
 * ⚠️  NEEDS OWNER REVIEW BEFORE LAUNCH. These are plain-English drafts written from how ENQOR actually
 * works (docs/PRODUCT_FACTS.md). They are not legal advice; have a lawyer read them. Replace every
 * [BRACKETED] value in `PLACEHOLDERS` below — that is the only place the placeholders live.
 *
 * No JSX in this file so the wording can be tested (tests/legal.test.ts).
 */

import { FIRST_PAYMENT_LINE, OFFER, PLANS, PLAN_PRICES, YEARLY_MONTHS, usd } from "@/lib/offer";

export const PLACEHOLDERS = {
  company: "Meareg Teame Gebremeskel, doing business as ENQOR",
  supportEmail: "support@enqor.site",
  address: "Addis Ababa, Ethiopia",
  effectiveDate: "December 20, 2026",
  governingLaw: "the State of Delaware, USA",
  retentionDays: "30 days",
} as const;

const { company: CO, supportEmail: MAIL, address: ADDR, governingLaw: LAW, retentionDays: DAYS } = PLACEHOLDERS;

export type Block = { p: string; link?: { href: string; label: string } } | { ul: string[] };
export type Section = { id: string; h: string; blocks: Block[] };
export type LegalDoc = {
  slug: "privacy" | "terms" | "sms-terms" | "refunds";
  /** Only when it changed after PLACEHOLDERS.effectiveDate. */
  updated?: string;
  title: string;
  description: string;
  intro: string;
  sections: Section[];
};

const p = (text: string): Block => ({ p: text });
const ul = (...items: string[]): Block => ({ ul: items });

/* --------------------------------------------------------------- privacy */
export const PRIVACY: LegalDoc = {
  slug: "privacy",
  title: "Privacy Policy",
  description: "What ENQOR collects, why, who sees it, and your choices. We never sell or share mobile numbers or text-message opt-in data for marketing.",
  intro: `This policy explains what information ENQOR collects, why we collect it, who we share it with, and the choices you have. "ENQOR", "we" and "us" mean ${CO}, ${ADDR}. Questions: ${MAIL}.`,
  sections: [
    {
      id: "who",
      h: "Who this covers",
      blocks: [
        p("ENQOR is software for heating and air-conditioning businesses. It texts back missed callers, collects service requests, and helps the business follow up. So we handle information about two groups of people:"),
        ul(
          "Businesses and their staff who use ENQOR (our customers).",
          "People who contact those businesses: callers, people who text, and anyone who fills in a business's request form (their customers).",
        ),
      ],
    },
    {
      id: "contacts",
      h: "If you contacted a business that uses ENQOR",
      blocks: [
        p("When you call, text, email or fill in a request form for one of these businesses, we handle the following on that business's behalf:"),
        ul(
          "What you give us: your name, phone number, email, address or ZIP code, the service you need, and your message.",
          "Calls: the number you called from, the number you called, the time, how long it lasted, and whether it was answered. We do not record calls. If you choose to leave a voicemail, that message is recorded and written out for the business.",
          "Texts and emails: the messages you send, the messages sent to you about your request, and whether they were delivered.",
          "Text-message consent: if you tick the consent box on a request form, we store the exact wording you agreed to, the time, and the page you were on.",
          "Opt-outs: if you reply STOP (or tell us in plain words not to text you), we record it and stop automatic texts to you.",
        ),
        p("The business decides how your information is used. It is their customer record: they see your request, contact you about it, and may keep it in their own records. If you want a copy, a correction or a deletion, contact the business first, or write to us at " + MAIL + " and we will help the business respond."),
        p("For this information, ENQOR acts as the business's service provider. We use it only to run the service for that business."),
      ],
    },
    {
      id: "texting",
      h: "Text messages: no selling, no sharing",
      blocks: [
        p("Mobile numbers and text-message opt-in data and consent are not shared with, sold to, or rented to third parties or affiliates for their marketing or promotional purposes. Not ever."),
        ul(
          "We only send the texts the business has set up: a reply to a missed call, replies to your enquiry, and follow-ups about it.",
          "Automatic texts include \"Reply STOP to opt out.\" Replying STOP stops them straight away.",
          "Automatic follow-ups are not sent overnight, and the business can choose not to send them on Sundays.",
          "Message and data rates may apply.",
        ),
        p("The full text-message rules are on our SMS Terms page (/sms-terms)."),
      ],
    },
    {
      id: "businesses",
      h: "If you are a business or staff member using ENQOR",
      blocks: [
        ul(
          "Account details: name, work email, phone number, your role, and your notification settings.",
          "Business settings: business name, time zone, opening hours, phone numbers, message wording, team and on-call schedule.",
          "Texting registration: your legal business name, address, EIN and the contact person you name. We send these to our phone provider to register your business with US phone carriers. The EIN is stored encrypted and deleted once the registration is approved.",
          "Connected accounts: if you save your own Twilio or email-provider details, the secret parts are stored encrypted and only the last 4 characters are shown again. API keys are stored only as a one-way hash.",
          "Activity: a log of important changes (settings, team, deletions) and of the automatic messages we send for you, so you can see what happened and why.",
          "Technical data: sign-in records, and error reports when something breaks, so we can fix it.",
        ),
        p("We use this to run and secure ENQOR, to support you, and to improve the service. We do not sell personal information and we do not use it for advertising."),
      ],
    },
    {
      id: "sharing",
      h: "Who we share information with",
      blocks: [
        p("A small number of providers help us run ENQOR. Each receives only what it needs for its job."),
        ul(
          "Supabase: database and sign-in.",
          "Vercel: hosting the app and website.",
          "Twilio: phone calls and text messages.",
          "Our email providers: sending sign-in links, alerts and (if the business uses it) email replies.",
        ),
        p("A business can also connect its own tools (webhooks or API keys). When it does, ENQOR sends the information the business chose to the address the business set."),
        p("We may disclose information if the law requires it, to protect someone's safety, or as part of a sale or merger of ENQOR (this policy would continue to apply). Apart from that, we do not share personal information with anyone."),
      ],
    },
    {
      id: "keeping",
      h: "How long we keep it",
      blocks: [
        ul(
          "Lead and customer records stay while the business keeps its account, unless the business deletes them.",
          `When a business closes its account, we delete its data within ${DAYS}, except anything we must keep by law. Backups are overwritten within ${DAYS}.`,
          "Opt-out records are kept for as long as needed to keep honouring them.",
        ),
      ],
    },
    {
      id: "security",
      h: "Security",
      blocks: [
        ul(
          "Each business's data is kept separate in our database, so one business cannot see another's.",
          "Connections to ENQOR are encrypted (HTTPS), and stored secrets are encrypted.",
          "Staff permissions limit who inside a business can see what.",
          "We monitor for unexpected errors.",
        ),
        p("No system is perfectly secure. If a breach affects your information, we will tell the affected businesses, and you where the law requires, without undue delay."),
      ],
    },
    {
      id: "choices",
      h: "Your choices",
      blocks: [
        ul(
          "Stop texts: reply STOP at any time.",
          `Access, correction or deletion: contact the business you dealt with, or write to us at ${MAIL}. We will reply within 30 days and will not treat you differently for asking.`,
          "Depending on where you live, you may have extra rights under your state's privacy law. We will honour them.",
        ),
      ],
    },
    {
      id: "children",
      h: "Children",
      blocks: [p("ENQOR is for businesses. It is not meant for children under 13, and we do not knowingly collect their information.")],
    },
    {
      id: "changes",
      h: "Changes to this policy",
      blocks: [p("If we change this policy in a way that matters, we will update the date at the top and tell business customers by email or in the app before the change takes effect.")],
    },
    {
      id: "contact",
      h: "Contact us",
      blocks: [p(`${CO} · ${ADDR} · ${MAIL}`)],
    },
  ],
};

/* ----------------------------------------------------------------- terms */
export const TERMS: LegalDoc = {
  slug: "terms",
  updated: "December 22, 2026",
  title: "Terms of Service",
  description: "The agreement between ENQOR and the businesses that use it: your account, texting rules, your data, and what we each promise.",
  intro: `These terms are an agreement between ${CO} ("ENQOR", "we") and the business that signs up ("you"). By creating an account or using ENQOR you agree to them. If you sign up for a company, you confirm you are allowed to commit it.`,
  sections: [
    {
      id: "what",
      h: "What ENQOR does",
      blocks: [
        p("ENQOR helps heating and air-conditioning businesses answer enquiries. It texts back missed callers, collects requests through a hosted form or API, alerts your team, follows up for you the way you set it up, and tracks quotes, tasks and visits."),
        p("ENQOR is a tool. You stay responsible for your business, your customers, and the messages sent in your name."),
      ],
    },
    {
      id: "account",
      h: "Your account",
      blocks: [
        ul(
          "Keep sign-in links and API keys private. You are responsible for what happens under your account and keys.",
          "Owners and admins decide who on your team has access and what staff can see.",
          `If you think your account has been misused, tell us straight away at ${MAIL}.`,
        ),
      ],
    },
    {
      id: "texting",
      h: "Texting rules: your responsibility",
      blocks: [
        p("Text messages are regulated (in the US, for example, by the TCPA and by mobile-carrier rules, including A2P 10DLC registration). You agree that:"),
        ul(
          "You have the right to contact the people ENQOR texts or emails for you. ENQOR's defaults only text people who contacted you or who agreed on your form, but you control the wording, timing and settings.",
          "You will complete and keep up to date any registration your messaging provider requires.",
          "You will not use ENQOR for marketing blasts, bought lists, or anyone who has not contacted you. The one exception: marketing texts to your own customers who agreed to them in writing. Keep proof of that agreement.",
          "You will honour opt-outs. ENQOR stops automatic texts when someone replies STOP. Do not add them back without their fresh consent.",
          "You will respect quiet hours and any local rules that apply to you.",
        ),
        p("We may pause messaging on an account that we reasonably believe is breaking these rules or putting the shared phone network at risk. Where we can, we will tell you first."),
      ],
    },
    {
      id: "data",
      h: "Your data",
      blocks: [
        ul(
          "You own your data: your customers' details, leads, quotes and settings. We handle it to provide ENQOR, as the Privacy Policy describes.",
          "You are responsible for having the right to give us this information, and for answering your own customers' privacy requests (we will help).",
          `You can ask for a copy of your data at any time at ${MAIL}. When you close your account we delete it as the Privacy Policy describes.`,
        ),
      ],
    },
    {
      id: "connected",
      h: "Connected accounts and integrations",
      blocks: [
        ul(
          "If you connect your own Twilio or email account, you are responsible for that account and its charges.",
          "Webhooks send events to addresses you choose. Make sure they are yours and secure.",
          "We store the secrets you give us encrypted and never show them again. Keep your own copies.",
        ),
      ],
    },
    {
      id: "use",
      h: "Acceptable use",
      blocks: [
        p("Do not:"),
        ul(
          "break the law or anyone's rights",
          "send spam or misleading messages",
          "try to reach another business's data",
          "probe or overload ENQOR's systems",
          "resell ENQOR without our written permission",
        ),
      ],
    },
    {
      id: "fees",
      h: "Fees",
      blocks: [
        p(`ENQOR has three plans for one location, in US dollars a month: ${PLAN_PRICES}. On Growth and Pro, each extra location is ${usd(OFFER.extraLocation)} a month. A plan paid for a year at once costs ${YEARLY_MONTHS} months. There is no setup fee. If we agreed something different with you in writing, that applies instead.`),
        ul(
          "You pay for each month in advance. We start setting up your number and your texting registration once your first payment has arrived.",
          FIRST_PAYMENT_LINE,
          `Each plan covers a number of missed calls a month: ${PLANS.map((p) => `${p.calls} on ${p.name}`).join(", ")}. ENQOR keeps working if you go over. If that happens two months in a row, we will ask you to move to the next plan.`,
          "The price includes your ENQOR phone number, normal use of calls and texts, and the carrier registration. If your phone-provider account is in your own name, the provider bills you for these, and we take that amount off your next invoice.",
          "You can cancel at any time. You keep ENQOR until the end of the month you have paid for, and we do not charge you again.",
        ),
        { p: "When we refund, and how to cancel:", link: { href: "/refunds", label: "Refund and Cancellation Policy" } },
      ],
    },
    {
      id: "availability",
      h: "Availability and changes",
      blocks: [
        ul(
          "We work to keep ENQOR running and we monitor it, but it can be unavailable at times (maintenance, outages at our providers).",
          "Do not rely on ENQOR as your only way to take emergency calls. Keep your office phone working.",
          "We may improve or change features. If a change significantly reduces what you are paying for, we will tell you in advance.",
        ),
      ],
    },
    {
      id: "ending",
      h: "Ending the agreement",
      blocks: [
        ul(
          "You can close your account at any time. If you have paid for the month, you keep ENQOR until that month ends.",
          "We may suspend or close an account for serious or repeated breaches of these terms, or for non-payment, with notice where reasonable.",
          "The parts about your data, liability and the general terms continue after the agreement ends.",
        ),
      ],
    },
    {
      id: "liability",
      h: "Warranties and liability",
      blocks: [
        ul(
          "ENQOR is provided \"as is\". We do not promise it will be uninterrupted or error-free.",
          "We are not liable for indirect or consequential losses, such as lost jobs or lost profit.",
          "Our total liability is limited to the fees you paid us in the 12 months before the claim.",
          "You are responsible for messages sent in breach of the texting rules above.",
        ),
      ],
    },
    {
      id: "general",
      h: "General",
      blocks: [
        ul(
          `These terms are governed by the laws of ${LAW}.`,
          "If we change these terms in a way that matters, we will give you notice before the change takes effect. Continuing to use ENQOR after that means you accept them.",
        ),
        p(`Contact: ${CO} · ${ADDR} · ${MAIL}`),
      ],
    },
  ],
};

/* ------------------------------------------------------------- sms terms */
export const SMS_TERMS: LegalDoc = {
  slug: "sms-terms",
  title: "SMS Terms",
  description: "How ENQOR text messages work: what we send, how often, how to opt out with STOP, and how to get help.",
  intro: `These terms cover the text-message program run by ${CO} ("ENQOR") on behalf of the heating and air-conditioning (HVAC) business you contacted.`,
  sections: [
    {
      id: "program",
      h: "Program name",
      blocks: [p("ENQOR, on behalf of the HVAC business you contacted. Each text starts by naming that business, so you always know who it is from.")],
    },
    {
      id: "messages",
      h: "What messages you get",
      blocks: [
        p("You only get texts about your own request to the business:"),
        ul(
          "A missed-call follow-up: if you called the business and nobody picked up, we text you to ask how we can help and when to expect a call back.",
          "Replies to your enquiry: answers to a text you sent, or to a request you made on the business's website or request form.",
          "Follow-ups about that same request, such as a reminder that the business is still waiting to hear from you, or a visit confirmation if you book one.",
          "Visit times you can pick by replying with a number, if the business offers that, and a reminder of the visit you picked.",
          "After a finished visit, at most one message asking how it went, with a link to the business's own review page, if the business uses that.",
        ),
        p("A business may send you an occasional offer or reminder, only if you agreed to marketing texts from it. Reply STOP to end them. Otherwise we do not send marketing or promotional texts, and we never text people who have not contacted the business or agreed on a form."),
      ],
    },
    {
      id: "consent",
      h: "How you agree",
      blocks: [
        ul(
          "By calling or texting the business, you are asking to hear back, so we may text you about that call or message.",
          "On a website or request form, you agree by ticking the box next to the text-message wording before you submit.",
          "By replying with a number to pick a visit time, you agree to texts about that visit, as the text with the times says.",
          "Agreeing to texts is not a condition of buying anything.",
        ),
      ],
    },
    {
      id: "frequency",
      h: "How often",
      blocks: [p("Message frequency varies. It depends on your request and on how the conversation goes. Follow-ups are not sent overnight, and the business can turn them off on Sundays. We send at most one automatic follow-up per day.")],
    },
    {
      id: "rates",
      h: "Costs",
      blocks: [p("Msg & data rates may apply. They are charged by your mobile carrier, not by ENQOR.")],
    },
    {
      id: "optout",
      h: "Opt out and help",
      blocks: [
        ul(
          "Reply STOP at any time to opt out. You will get one message confirming it, and then no more texts from the program.",
          "Reply HELP for help, or contact us at " + MAIL + ".",
          "Changed your mind? Reply START to turn texts back on.",
        ),
      ],
    },
    {
      id: "carriers",
      h: "Carriers",
      blocks: [p("Mobile carriers are not liable for delayed or undelivered messages.")],
    },
    {
      id: "privacy",
      h: "Your privacy",
      blocks: [p("Mobile numbers and text-message opt-in data are not shared with or sold to third parties or affiliates for marketing purposes. See our Privacy Policy (/privacy) for the full details.")],
    },
    {
      id: "contact",
      h: "Contact",
      blocks: [p(`${CO} · ${ADDR} · ${MAIL}`)],
    },
  ],
};

/* --------------------------------------------------------------- refunds */
// The owner's terms, agreed 2026-12-22. Don't add a condition here that they haven't decided.
export const REFUNDS: LegalDoc = {
  slug: "refunds",
  updated: "December 22, 2026",
  title: "Refund and Cancellation Policy",
  description: "When ENQOR refunds your first month, and how to cancel.",
  intro: `This policy is for businesses that pay for ENQOR. It says when we refund your first month and how to cancel. "ENQOR", "we" and "us" mean ${CO}.`,
  sections: [
    {
      id: "refund",
      h: "First-month refund",
      blocks: [
        p("We refund your first month if both of these are true:"),
        ul(
          "At least 10 calls from mobile phones were missed in your first 30 days of texting.",
          "None of those missed callers replied to the text ENQOR sent.",
        ),
      ],
    },
    {
      id: "cancel",
      h: "Cancelling",
      blocks: [
        p(`ENQOR is month to month. You can close your account at any time. To do that, write to ${MAIL}.`),
        p("You keep ENQOR until the end of the month you have paid for, and it stops before the next one. We do not charge you again. Apart from the first-month refund above, we do not refund part of a month."),
      ],
    },
    {
      id: "contact",
      h: "Contact",
      blocks: [
        p(`Questions about a refund or cancelling: ${MAIL}.`),
        { p: "This policy is part of our", link: { href: "/terms", label: "Terms of Service" } },
      ],
    },
  ],
};

export const LEGAL_DOCS = [PRIVACY, TERMS, SMS_TERMS, REFUNDS] as const;
