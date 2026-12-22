import type { Metadata } from "next";
import Link from "next/link";
import "./pricing.css";
import { Calculator, Plans, type Pricing } from "./plans";

export const metadata: Metadata = {
  title: { absolute: "Pricing · ENQOR" },
  description:
    "ENQOR is $299 a month for one location and $149 for each extra one, with no setup fee. Missed-call text-back, urgent sorting, callback reminders and follow-ups for heating and cooling companies.",
};

// Agreed by the owner on 2026-12-22: one plan, no setup fee, month to month.
const PRICING: Pricing = {
  plans: [
    {
      id: "one",
      name: "One location",
      forWhom: "Everything ENQOR does, for your whole team.",
      monthly: 299,
      unit: "/mo",
      note: "Month to month, no setup fee",
      main: true,
      features: [
        "Unlimited team members",
        "Missed-call text-back from your business name",
        "Texts and website forms in one lead list",
        "Urgent sorting for no-heat and no-cooling jobs",
        "Callback clock, reminders and escalation",
        "24-hour follow-up text for unreached leads",
        "Quote follow-up: text, email, text over 7 days",
        "Reports: booked value, recovered, lost reasons",
      ],
    },
    {
      id: "extra",
      name: "Each extra location",
      forWhom: "Another branch or business on the same account.",
      monthly: 149,
      unit: "/mo",
      note: "Added to the first location, no setup fee",
      features: [
        "Everything in the first location",
        "Several businesses on one sign-in",
        "Its own number, hours and team",
        "Its own urgent keywords and templates",
        "Its own reports",
      ],
    },
  ],
};

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

type Cell = true | string;
type Row = [feature: string, value: Cell];

const COMPARE: Array<{ group: string; rows: Row[] }> = [
  {
    group: "Capture",
    rows: [
      ["Phone number on your own Twilio account", "1 per location"],
      ["Rings your office phone for 20 seconds first", true],
      ["Instant text-back on missed calls from mobile numbers", true],
      ["Inbound texts become leads", true],
      ["Hosted enquiry page and website form endpoint", true],
      ["Repeat enquiries merged for 30 days", true],
    ],
  },
  {
    group: "Respond",
    rows: [
      ["Urgent sorting with editable keywords", true],
      ["Gas safety line on urgent replies", true],
      ["Text or email acknowledgement by open, closed, urgent", true],
      ["Customer replies forwarded to the team", true],
      ["Editable message templates", true],
    ],
  },
  {
    group: "Follow up",
    rows: [
      ["Callback clock: 15 open minutes, 10 for urgent", true],
      ["Reminder at target, escalation 30 minutes later", true],
      ["Claim a lead to stop reminders for everyone else", true],
      ["Follow-up text after 24 hours if nobody reached them", true],
      ["Quote sequence: text 24 h, email 72 h, text 7 days", true],
      ["Quiet hours, no Sundays, one follow-up text a day", true],
      ["STOP and plain-language opt-out", true],
    ],
  },
  {
    group: "Measure",
    rows: [
      ["Full message and event history on every lead", true],
      ["Reports over 7, 30 and 90 days", true],
      ["Booked and recovered-by-follow-up value", true],
      ["Missed calls called back or replied", true],
      ["Enquiries by source, reasons for lost leads", true],
    ],
  },
  {
    group: "Team & control",
    rows: [
      ["Team members", "Unlimited"],
      ["Owner, admin and staff roles", true],
      ["Businesses on one account", "Several, $149 a month each after the first"],
      ["Emergency stop for all automatic messages", true],
      ["Pause automation on a single lead", true],
      ["Demo mode: messages logged, not sent", true],
      ["Text and call charges", "Billed by Twilio at cost"],
    ],
  },
];

const PILLARS: Array<[string, string, string]> = [
  ["001", "Capture", "Missed calls, texts and website forms each become a lead with a reply already sent."],
  ["002", "Respond", "No-heat, no-cooling and gas-smell messages are marked urgent with a 10-minute target, any hour."],
  ["003", "Follow up", "Reminders at the callback target, escalation to owners and admins, polite follow-up texts."],
  ["004", "Control", "Quiet hours, STOP handling, an emergency stop switch and demo mode before you go live."],
];

const FAQ: Array<[string, string]> = [
  [
    "What counts as a text?",
    "Each text ENQOR sends for your business: the missed-call text-back, acknowledgements, follow-ups, texts your team sends from a lead and team alerts. They go through your own Twilio account, so Twilio bills you for them directly at its usual rates. ENQOR adds nothing on top.",
  ],
  [
    "Is there a limit on texts?",
    "No ENQOR limit. You pay Twilio for what you send. Reports show how many automatic messages went out, so you can see where you stand.",
  ],
  [
    "Can we try it without texting real customers?",
    "Yes. Turn on demo mode and every text and email is written to the lead's history instead of being sent. You see exactly what a customer would have received.",
  ],
  [
    "We run more than one business. Does that work?",
    "Yes. One account can hold several businesses, each with its own number, opening hours, team, urgent keywords and message templates. The first is $299 a month and each extra one is $149.",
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
  return <span className="pc-val">{v}</span>;
}

export default function PricingPage() {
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
            One plan: $299 a month. It texts back missed callers, sorts urgent jobs and keeps the callback clock running.
          </p>
        </div>
        <h2 className="sr-only">Prices</h2>
        <Plans pricing={PRICING} />
      </section>

      {/* ------------------------------------------------------------ Compare */}
      <section className="sec wrap" aria-labelledby="cmp-h">
        <div className="sec-head" data-reveal>
          <h2 id="cmp-h" className="h-md">
            Everything in the plan
          </h2>
          <p className="lead muted">Every location gets all of it.</p>
        </div>
        <div className="pc-scroll" data-reveal style={d(80)} tabIndex={0} role="region" aria-label="What the plan includes">
          <table className="pc-tbl">
            <caption className="sr-only">Features included in the plan</caption>
            <thead>
              <tr>
                <th scope="col" className="pc-th-feat">
                  <span className="faint">Feature</span>
                </th>
                <th scope="col">
                  <span className="pc-th-name">ENQOR</span>
                </th>
              </tr>
            </thead>
            {COMPARE.map((g, gi) => (
              <tbody key={g.group}>
                <tr className="pc-grp">
                  <th scope="rowgroup" colSpan={2}>
                    <span className="mono green">{String(gi + 1).padStart(3, "0")}</span>
                    {g.group}
                  </th>
                </tr>
                {g.rows.map(([f, v]) => (
                  <tr key={f}>
                    <th scope="row">{f}</th>
                    <td>
                      <Mark v={v} />
                    </td>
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
            How it works for you
          </h2>
          <p className="lead muted">
            Texts and calls run through your own Twilio account and are billed by Twilio at cost. Runs in the browser on desktop and phone, sign-in by emailed link.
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
            Questions about pricing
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
