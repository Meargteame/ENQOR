import type { Metadata } from "next";
import Link from "next/link";
import "./pricing.css";
import { Calculator, Plans, type Pricing } from "./plans";

export const metadata: Metadata = {
  title: { absolute: "Pricing · ENQOR" },
  description:
    "Plans for heating and cooling companies: missed-call text-back, urgent sorting, callback reminders and follow-ups. One business, a whole team, or several locations on one account.",
};

// SAMPLE PRICES — confirm before launch
const PRICING: Pricing = {
  annualMonthsFree: 2,
  includedTexts: 1000,
  extraTextPrice: 0.02,
  plans: [
    {
      id: "starter",
      name: "Starter",
      forWhom: "One shop, one number, a small crew.",
      monthly: 79,
      unit: "/mo",
      cta: "Start with Starter",
      features: [
        "1 business, 1 ENQOR number",
        "Up to 3 team members",
        "Missed-call text-back from your business name",
        "Texts and website forms in one lead list",
        "Urgent sorting for no-heat and no-cooling jobs",
        "Callback clock, reminders and escalation",
        "24-hour follow-up text for unreached leads",
      ],
    },
    {
      id: "pro",
      name: "Pro",
      forWhom: "A full office with techs, dispatch and quotes out.",
      monthly: 149,
      unit: "/mo",
      recommended: true,
      cta: "Start with Pro",
      features: [
        "Everything in Starter",
        "Unlimited team members",
        "Owner, admin and staff roles",
        "Quote follow-up: text, email, text over 7 days",
        "Reports: booked value, recovered, lost reasons",
        "Median first reply and time to a person",
      ],
    },
    {
      id: "multi",
      name: "Multi-location",
      forWhom: "Several businesses or branches on one account.",
      monthly: 119,
      unit: "/mo per location",
      cta: "Start with Multi-location",
      features: [
        "Everything in Pro, for each location",
        "Several businesses on one sign-in",
        "Own number, hours and team per location",
        "Own urgent keywords and templates per location",
        "Reports for each location",
      ],
    },
  ],
};

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

type Cell = boolean | string;
type Row = [feature: string, starter: Cell, pro: Cell, multi: Cell];

const texts = `${PRICING.includedTexts.toLocaleString("en-US")}`;

const COMPARE: Array<{ group: string; rows: Row[] }> = [
  {
    group: "Capture",
    rows: [
      ["ENQOR phone number", "1", "1", "1 per location"],
      ["Rings your office phone for 20 seconds first", true, true, true],
      ["Instant text-back on every missed call", true, true, true],
      ["Inbound texts become leads", true, true, true],
      ["Hosted enquiry page and website form endpoint", true, true, true],
      ["Repeat enquiries merged for 30 days", true, true, true],
    ],
  },
  {
    group: "Respond",
    rows: [
      ["Urgent sorting with editable keywords", true, true, true],
      ["Gas safety line on urgent replies", true, true, true],
      ["Text or email acknowledgement by open, closed, urgent", true, true, true],
      ["Customer replies forwarded to the team", true, true, true],
      ["Editable message templates", true, true, true],
    ],
  },
  {
    group: "Follow up",
    rows: [
      ["Callback clock: 15 open minutes, 10 for urgent", true, true, true],
      ["Reminder at target, escalation 30 minutes later", true, true, true],
      ["Claim a lead to stop reminders for everyone else", true, true, true],
      ["Follow-up text after 24 hours if nobody reached them", true, true, true],
      ["Quote sequence: text 24 h, email 72 h, text 7 days", false, true, true],
      ["Quiet hours, no Sundays, one follow-up text a day", true, true, true],
      ["STOP and plain-language opt-out", true, true, true],
    ],
  },
  {
    group: "Measure",
    rows: [
      ["Full message and event history on every lead", true, true, true],
      ["Reports over 7, 30 and 90 days", false, true, true],
      ["Booked and recovered-by-follow-up value", false, true, true],
      ["Missed calls called back or replied", false, true, true],
      ["Enquiries by source, reasons for lost leads", false, true, true],
    ],
  },
  {
    group: "Team & control",
    rows: [
      ["Team members", "Up to 3", "Unlimited", "Unlimited"],
      ["Owner, admin and staff roles", false, true, true],
      ["Businesses on one account", "1", "1", "Several"],
      ["Emergency stop for all automatic messages", true, true, true],
      ["Pause automation on a single lead", true, true, true],
      ["Demo mode: messages logged, not sent", true, true, true],
      ["Texts included each month", texts, texts, `${texts} per location`],
    ],
  },
];

const PILLARS: Array<[string, string, string]> = [
  ["001", "Capture", "Missed calls, texts and website forms each become a lead with a reply already sent."],
  ["002", "Respond", "No-heat, no-cooling and gas-smell messages are marked urgent with a 10-minute target, any hour."],
  ["003", "Follow up", "Reminders at the callback target, escalation to owners and admins, polite follow-up texts."],
  ["004", "Control", "Quiet hours, STOP handling, an emergency stop switch and demo mode before you go live."],
];

const extra = `$${PRICING.extraTextPrice.toFixed(2)}`;

const FAQ: Array<[string, string]> = [
  [
    "What counts as a text?",
    `Each text ENQOR sends for your business: the missed-call text-back, acknowledgements, follow-ups, texts your team sends from a lead and team alerts. Every plan includes ${texts} a month per business.`,
  ],
  [
    "What if we send more than the included texts?",
    `Texts beyond the ${texts} included each month are ${extra} each. Reports show how many automatic messages went out, so you can see where you stand.`,
  ],
  [
    "Can we try it without texting real customers?",
    "Yes. Turn on demo mode and every text and email is written to the lead's history instead of being sent. You see exactly what a customer would have received.",
  ],
  [
    "We run more than one business. Does that work?",
    "Yes. One account can hold several businesses, each with its own ENQOR number, opening hours, team, urgent keywords and message templates.",
  ],
  [
    "Who on my team can change settings?",
    "Owners and admins change hours, templates, team members and the emergency stop, and receive escalations. Staff work the leads: claim, call, text and update status.",
  ],
  [
    "Will it text our customers at night?",
    "Only the instant reply to someone who just called or texted you. Follow-ups wait between 8 PM and 8 AM, skip Sundays and stop at one a day per lead.",
  ],
];

function Mark({ v }: { v: Cell }) {
  if (v === true)
    return (
      <span className="pc-yes" aria-label="Included">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
          <path d="M2.5 7.4 5.6 10.4 11.5 3.8" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      </span>
    );
  if (v === false)
    return (
      <span className="pc-no" aria-label="Not included">
        —
      </span>
    );
  return <span className="pc-val">{v}</span>;
}

export default function PricingPage() {
  const plans = PRICING.plans;
  return (
    <>
      {/* ------------------------------------------------------------ Hero + plans */}
      <section className="wrap pc-hero" aria-labelledby="pc-h">
        <div className="pc-hero-top">
          <h1 id="pc-h" className="h-display pc-title" data-reveal>
            Pricing for
            <br /> HVAC offices.
          </h1>
          <p className="lead muted" data-reveal style={d(80)}>
            Every plan answers missed calls, sorts urgent jobs and keeps the callback clock running. Pick the one that
            fits your office.
          </p>
        </div>
        <h2 className="sr-only">Plans</h2>
        <Plans pricing={PRICING} />
      </section>

      {/* ------------------------------------------------------------ Compare */}
      <section className="sec wrap" aria-labelledby="cmp-h">
        <div className="sec-head" data-reveal>
          <h2 id="cmp-h" className="h-md">
            Compare plans
          </h2>
          <p className="lead muted">The text-back, urgent sorting and callback clock are the same on every plan.</p>
        </div>
        <div className="pc-scroll" data-reveal style={d(80)} tabIndex={0} role="region" aria-label="Plan comparison, scrolls sideways">
          <table className="pc-tbl">
            <caption className="sr-only">Features included in each plan</caption>
            <thead>
              <tr>
                <th scope="col" className="pc-th-feat">
                  <span className="faint">Feature</span>
                </th>
                {plans.map((p) => (
                  <th key={p.id} scope="col" className={p.recommended ? "pc-th-rec" : undefined}>
                    <span className="pc-th-name">
                      {p.name}
                      {p.recommended ? <i className="dot pc-th-dot" aria-hidden /> : null}
                    </span>
                    <span className="faint num">
                      ${p.monthly}
                      {p.unit}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            {COMPARE.map((g, gi) => (
              <tbody key={g.group}>
                <tr className="pc-grp">
                  <th scope="rowgroup" colSpan={4}>
                    <span className="mono green">{String(gi + 1).padStart(3, "0")}</span>
                    {g.group}
                  </th>
                </tr>
                {g.rows.map(([f, ...cells]) => (
                  <tr key={f}>
                    <th scope="row">{f}</th>
                    {cells.map((c, i) => (
                      <td key={plans[i].id} className={plans[i].recommended ? "pc-td-rec" : undefined}>
                        <Mark v={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </section>

      {/* ------------------------------------------------------------ Calculator */}
      <section className="sec">
        <div className="band-night pc-calc-band" aria-labelledby="calc-h">
          <div className="wrap">
            <div className="sec-head pc-calc-head" data-reveal>
              <h2 id="calc-h" className="h-md">
                What a missed call costs you
              </h2>
              <p className="lead faint">
                Put in your own numbers. The result is an estimate from what you enter, not a promise of results.
              </p>
            </div>
            <div data-reveal style={d(80)}>
              <Calculator pricing={PRICING} />
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ Included */}
      <section className="sec wrap pc-inc" aria-labelledby="inc-h">
        <div className="sec-head" data-reveal>
          <h2 id="inc-h" className="h-md">
            Every plan includes
          </h2>
          <p className="lead muted">
            {texts} texts a month, then {extra} each. Runs in the browser on desktop and phone, sign-in by emailed link.
          </p>
        </div>
        <ol className="pc-pillars">
          {PILLARS.map(([i, h, p], n) => (
            <li key={i} data-reveal style={d(n * 70)}>
              <span className="mono green">{i}</span>
              <h3 className="h-xs">{h}</h3>
              <p className="muted">{p}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ------------------------------------------------------------ FAQ */}
      <section className="sec wrap pc-faq" aria-labelledby="faq-h">
        <div className="pc-faq-head" data-reveal>
          <h2 id="faq-h" className="h-md">
            Questions about plans
          </h2>
          <p className="muted">
            More about how it works on the{" "}
            <Link href="/features" className="text-link pc-ul">
              features page
            </Link>
            .
          </p>
        </div>
        <div className="faq">
          {FAQ.map(([q, a], i) => (
            <details key={q} className="qa" data-reveal style={d(i * 40)}>
              <summary>
                <span>{q}</span>
                <span className="pm" aria-hidden />
              </summary>
              <p className="muted">{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------ CTA */}
      <section className="sec wrap" aria-labelledby="end-h">
        <div className="band-soft pc-end" data-reveal>
          <div>
            <h2 id="end-h" className="h-md">
              Answer the next missed call
            </h2>
            <p className="lead">
              Sign in with your email, name your business, set your hours. Try it in demo mode before a customer sees a
              thing.
            </p>
          </div>
          <div className="pc-end-act">
            <Link href="/login" className="sq-btn sq-btn-dark sq-btn-lg arrow">
              Get started
            </Link>
            <Link href="/features" className="sq-btn sq-btn-light sq-btn-lg">
              See features
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
