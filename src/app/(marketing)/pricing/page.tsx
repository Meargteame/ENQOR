import type { Metadata } from "next";
import Link from "next/link";
import "./pricing.css";
import {
  EXTRA_LOCATION_LINE,
  GUARANTEE_LINE,
  CLIENT_HOLDS_PHONE_ACCOUNT,
  FIRST_PAYMENT_LINE,
  INCLUDED,
  NOT_INCLUDED,
  NO_SETUP_FEE_LINE,
  OFFER,
  PRICE_LINE,
  STEPS,
  SUPPORT_LINE,
  WAIT_LINE,
  YOUR_TIME,
  usd,
} from "@/lib/offer";
import { Calculator } from "./plans";

export const metadata: Metadata = {
  title: { absolute: "Pricing · ENQOR" },
  description: `Missed-call text-back for heating and cooling companies, set up for you. ${PRICE_LINE} for one location, with no setup fee and no contract.`,
};

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

const FAQ: Array<[string, string]> = [
  ["Is there really no setup fee?", `Yes. You pay ${PRICE_LINE} and nothing else to start. That covers your ENQOR number, normal use of calls and texts, and the registration with US phone carriers.${CLIENT_HOLDS_PHONE_ACCOUNT ? " The phone company bills you for those in your own account, and we take that amount off your next ENQOR invoice." : ""}`],
  ["Do I pay before it works?", `You pay for the first month before we order your number and register your business. ${FIRST_PAYMENT_LINE} ${WAIT_LINE}`],
  ["How does the refund work?", `${GUARANTEE_LINE} The ${OFFER.guaranteeDays} days start when texting is switched on. We count the calls and tell you ourselves.`],
  ["Is there a contract?", "No. It's month to month. Cancel whenever you like, and you keep ENQOR until the month you paid for ends."],
  ["Can I keep my number if I leave?", "Your business number never moves, so you just turn off forwarding. The number we text from is yours to keep too."],
  ["We have more than one location", `${EXTRA_LOCATION_LINE} Each one gets its own number, hours, team and messages, on the same sign-in.`],
  ["Which companies is it for?", "Heating and cooling companies in the US. Tell us about your calls first if you're not sure it fits. If you rarely miss any, we'll say so."],
];

export default function PricingPage() {
  return (
    <>
      {/* ------------------------------------------------------------ The plan */}
      <section className="wrap pc-hero" aria-labelledby="pc-h">
        <div className="pc-hero-top">
          <h1 id="pc-h" className="h-display pc-title" data-reveal>
            One plan,
            <br /> set up for you.
          </h1>
          <p className="lead muted" data-reveal style={d(80)}>
            Every missed caller gets a text from your business, and your team is reminded until someone calls back.
          </p>
        </div>
        <div className="pc-one" data-reveal style={d(140)}>
          <div className="pc-one-a">
            <h2 className="sr-only">Price</h2>
            <p className="pc-price">
              <span className="pc-amt num">{usd(OFFER.monthly)}</span>
              <span className="pc-unit">a month, one location</span>
            </p>
            <p>
              {NO_SETUP_FEE_LINE} {EXTRA_LOCATION_LINE} No contract.
            </p>
            <Link href="/#start" className="sq-btn sq-btn-dark sq-btn-lg">
              Get started
            </Link>
            <div className="pc-promise">
              <h3 className="h-xs">Refund promise</h3>
              <p className="muted">{GUARANTEE_LINE}</p>
              <Link href="/refunds" className="text-link pc-ul">
                Refunds and cancellation
              </Link>
            </div>
          </div>
          <div className="pc-one-b">
            <h2 className="h-sm">What&apos;s included</h2>
            <ul className="pc-incl">
              {INCLUDED.map(([t, detail]) => (
                <li key={t}>
                  <b>{t}</b>
                  <span>{detail}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ Steps */}
      <section className="sec wrap" aria-labelledby="steps-h">
        <div className="sec-head" data-reveal>
          <h2 id="steps-h" className="h-md">
            What you do
          </h2>
          <p className="lead muted">{YOUR_TIME} {SUPPORT_LINE}</p>
        </div>
        <ol className="pc-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} data-reveal style={d(i * 70)}>
              <h3 className="h-xs">
                {i + 1}. {s.title}
              </h3>
              <span className="pc-when">{s.when}</span>
              <p className="muted">{s.detail}</p>
            </li>
          ))}
        </ol>
        <p className="pc-wait" data-reveal>
          {WAIT_LINE}
        </p>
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
              <Calculator />
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ Not included */}
      <section className="sec wrap pc-not" aria-labelledby="not-h">
        <h2 id="not-h" className="h-md" data-reveal>
          What it doesn&apos;t do
        </h2>
        <ul data-reveal style={d(80)}>
          {NOT_INCLUDED.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>

      {/* ------------------------------------------------------------ FAQ */}
      <section className="sec wrap pc-faq" aria-labelledby="faq-h">
        <div className="pc-faq-head" data-reveal>
          <h2 id="faq-h" className="h-md">
            Questions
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
            <p className="lead">Tell us where to reach you. A person will answer your questions and get you going.</p>
          </div>
          <div className="pc-end-act">
            <Link href="/#start" className="sq-btn sq-btn-dark sq-btn-lg">
              Get started
            </Link>
            <Link href="/#how" className="sq-btn sq-btn-light sq-btn-lg">
              See how it works
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
