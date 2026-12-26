import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { Calculator, Cases, Dock, Icon, Platform, SignupForm } from "./live";
import { BookCallForm } from "./book-call";
import { TourPlayer } from "./video-player";
import "./home.css";

export const metadata: Metadata = {
  title: { absolute: "ENQOR · Every missed call, texted back in seconds" },
  description:
    "ENQOR texts back the callers your office misses, alerts your team and keeps a clock on the callback. For heating and cooling companies. Free for 30 days, and we set it up for you.",
};

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

/* ------------------------------------------------------------------ data */

const WORKS_WITH = [
  { icon: "phone", name: "Your office phone", note: "Rings for 20 seconds first. Press 1 to take the call" },
  { icon: "form", name: "Your website form", note: "A hosted enquiry page, or your own form posts to us" },
  { icon: "chat", name: "Text messages", note: "Inbound texts become leads with a reply already sent" },
  { icon: "mail", name: "Email", note: "Alerts for your team. Forward your inbox to turn emails into leads" },
];
const TRADES = ["Furnaces", "Heat pumps", "Central AC", "Boilers", "Ductless", "Ductwork", "Indoor air"];

const WAITING = [
  { n: "Luis Ortega", job: "Repair", src: "Missed call", age: "17m", note: "2m over", pct: 100, late: true },
  { n: "Dana Whitfield", urgent: true, job: "No heat", src: "Text message", age: "8m", note: "2m left", pct: 80, late: false },
  { n: "Unknown caller", job: "Other", src: "Missed call", age: "4m", note: "11m left", pct: 27, late: false },
];

const RULES: Array<[string, string, string]> = [
  ["ring", "20 s", "Your office phone rings first, every time"],
  ["alarm", "10 min", "Callback target for urgent jobs, at any hour"],
  ["clock", "15 min", "Normal target, counted only in open hours"],
  ["moon", "8 PM–8 AM", "Quiet hours: follow-ups wait for morning"],
  ["stop", "STOP", "Honoured at once, in plain words too"],
];

const URGENT_WORDS = DEFAULT_SETTINGS.emergencyKeywords.slice(0, 6).join(", ");

const FAQ: Array<[string, string]> = [
  [
    "Do I need a new phone number?",
    "Yes, one local number on your own Twilio account, for your van, website and ads. We help you set it up. It rings your existing office phone for 20 seconds; if nobody picks up, the caller gets a text from your business name.",
  ],
  [
    "Will it text customers at night?",
    "Only an instant reply to someone who just called or texted you, and urgent alerts to your own team. Follow-ups never go out between 8 PM and 8 AM, or on Sundays, and at most one a day per lead. You can change the hours.",
  ],
  [
    "What counts as urgent?",
    `Messages that mention ${URGENT_WORDS} and similar words, plus every no-heat and no-cooling job. Urgency is decided when the lead comes in, and urgent leads get a 10-minute callback target at any hour.`,
  ],
  [
    "What happens when a customer replies?",
    "Their reply is forwarded to your team, pending follow-ups are cancelled and automation pauses on that lead, so a person takes it from there.",
  ],
  [
    "Who gets the alerts?",
    "Everyone you invite, by text or email. A reminder when the callback target passes, an escalation 30 minutes later. Claim a lead and the reminders stop for everyone else.",
  ],
  [
    "What if a customer replies STOP?",
    "They are opted out at once and get one confirmation. Plain words like “don't text me” or “remove me” count too. START opts them back in.",
  ],
  [
    "Does it work with my website form?",
    "Every business gets a hosted enquiry page, plus an address your existing form can post to. Web leads get the same reply and the same clock.",
  ],
  [
    "Do I need to install anything?",
    "No. ENQOR runs in the browser on a phone or a desk computer. Your team signs in with an emailed link, no password.",
  ],
];

/* ------------------------------------------------------- process scene */
/* One missed call, drawn: the office phone rings out its 20 seconds, a text
   flies to the caller, a teammate's phone lights up, the callback clock runs.
   CSS animates it; the static styles are the final frame (reduced motion). */

type Pt = [number, number];
const sv = (v: Record<string, string>) => v as React.CSSProperties;

function Phone({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <rect x="-30" y="-56" width="60" height="112" rx="15" className="hm-ps-body" />
      <rect x="-24" y="-48" width="48" height="96" rx="9" className="hm-ps-screen" />
      {children}
    </>
  );
}

function SceneSvg({ vertical }: { vertical?: boolean }) {
  const st: Pt[] = vertical
    ? [[80, 97.5], [80, 292.5], [80, 487.5], [80, 682.5]]
    : [[140, 150], [420, 150], [700, 150], [980, 150]];
  const path = vertical
    ? "M80 97.5 C 0 160, 0 230, 80 292.5 S 160 425, 80 487.5 S 0 620, 80 682.5"
    : "M140 150 C 250 50, 310 50, 420 150 S 590 250, 700 150 S 870 50, 980 150";
  // mid and end offsets for each hop (station n -> n+1)
  const hop = vertical
    ? [{ mx: "-70px", my: "97px", ex: "0px", ey: "195px" }, { mx: "70px", my: "97px", ex: "0px", ey: "195px" }, { mx: "-70px", my: "97px", ex: "0px", ey: "195px" }]
    : [{ mx: "140px", my: "-96px", ex: "280px", ey: "0px" }, { mx: "140px", my: "96px", ex: "280px", ey: "0px" }, { mx: "140px", my: "-96px", ex: "280px", ey: "0px" }];
  const tr = ([x, y]: Pt) => `translate(${x} ${y})`;
  return (
    <svg className={vertical ? "hm-ps-svg hm-ps-v" : "hm-ps-svg hm-ps-h"} viewBox={vertical ? "0 0 160 780" : "0 24 1120 236"} aria-hidden>
      <path d={path} className="hm-ps-path" />
      <path d={path} className="hm-ps-flow" />

      {/* 1 · the office phone rings for 20 seconds */}
      <g transform={tr(st[0])}>
        <g className="hm-ps-waves">
          <path d="M40 -18 A 26 26 0 0 1 40 18" />
          <path d="M50 -30 A 40 40 0 0 1 50 30" />
          <path d="M-40 -18 A 26 26 0 0 0 -40 18" />
          <path d="M-50 -30 A 40 40 0 0 0 -50 30" />
        </g>
        <Phone>
          <path className="hm-ps-ic" d="M-10 -9 c0-3 2-5 4-5 h3 l2.5 6.5 -3.2 2.2 c1.8 3.6 4.4 6.2 8 8 l2.2-3.2 6.5 2.5 v3 c0 2.2-2 4-5 4 c-10 0-18-8-18-18z" />
        </Phone>
        <g transform="translate(30 -58)">
          <circle r="20" className="hm-ps-badge" />
          <circle r="14" className="hm-ps-ttrack" />
          <circle r="14" className="hm-ps-timer" transform="rotate(-90)" />
        </g>
        <circle cx="-24" cy="-52" r="7" className="hm-ps-missed" />
      </g>

      {/* 2 · the caller's phone gets the text */}
      <g transform={tr(st[1])}>
        <Phone>
          <g className="hm-ps-inbox">
            <rect x="-20" y="-34" width="40" height="34" rx="8" className="hm-ps-card" />
            <circle cx="-12" cy="-26" r="3.5" className="hm-ps-blue" />
            <path d="M-5 -26 h18 M-14 -17 h27 M-14 -10 h18" className="hm-ps-lines" />
          </g>
          <circle cx="0" cy="24" r="7" className="hm-ps-head" />
          <path d="M-13 44 c0-9 6-13 13-13 s13 4 13 13" className="hm-ps-head" />
        </Phone>
      </g>

      {/* 3 · a teammate's phone lights up with the alert */}
      <g transform={tr(st[2])}>
        <Phone>
          <rect x="-24" y="-48" width="48" height="96" rx="9" className="hm-ps-lit" />
          <g className="hm-ps-alert">
            <rect x="-20" y="-38" width="40" height="24" rx="6" className="hm-ps-card" />
            <circle cx="-12" cy="-26" r="3" className="hm-ps-hotdot" />
            <path d="M-5 -29 h17 M-5 -22 h11" className="hm-ps-lines" />
          </g>
          <circle cx="0" cy="12" r="7" className="hm-ps-head" />
          <path d="M-13 32 c0-9 6-13 13-13 s13 4 13 13" className="hm-ps-head" />
        </Phone>
        <circle cx="24" cy="-52" r="7" className="hm-ps-ping" />
      </g>

      {/* 4 · the callback clock counts down */}
      <g transform={tr(st[3])}>
        <circle r="56" className="hm-ps-body" />
        <circle r="44" className="hm-ps-track" />
        <circle r="44" className="hm-ps-arc" transform="rotate(-90)" />
        {[0, 90, 180, 270].map((a) => (
          <line key={a} x1="0" y1="-52" x2="0" y2="-48" className="hm-ps-tickm" transform={`rotate(${a})`} />
        ))}
        <line x1="0" y1="0" x2="0" y2="-30" className="hm-ps-hand" />
        <circle r="4" className="hm-ps-pin" />
      </g>

      {/* what travels between them */}
      <g transform={tr(st[0])}>
        <g className="hm-ps-fly" style={sv({ "--mx": hop[0].mx, "--my": hop[0].my, "--ex": hop[0].ex, "--ey": hop[0].ey })}>
          <rect x="-22" y="-15" width="44" height="30" rx="10" className="hm-ps-card hm-ps-cardline" />
          <circle cx="-11" cy="0" r="4" className="hm-ps-blue" />
          <path d="M-3 -4 h16 M-3 4 h11" className="hm-ps-lines" />
        </g>
      </g>
      <g transform={tr(st[1])}>
        <circle r="7" className="hm-ps-pk hm-ps-pk2" style={sv({ "--mx": hop[1].mx, "--my": hop[1].my, "--ex": hop[1].ex, "--ey": hop[1].ey })} />
      </g>
      <g transform={tr(st[2])}>
        <circle r="7" className="hm-ps-pk hm-ps-pk3" style={sv({ "--mx": hop[2].mx, "--my": hop[2].my, "--ex": hop[2].ex, "--ey": hop[2].ey })} />
      </g>
    </svg>
  );
}

function ProcessScene() {
  const steps: Array<[string, string]> = [
    ["Rings 20 s", "your office phone first"],
    ["Text to the caller", "within seconds"],
    ["Team alerted", "with a call-back link"],
    ["Clock starts", "15 business min"],
  ];
  return (
    <figure className="hm-ps" aria-label="Illustration: a call rings the office for 20 seconds, the caller gets a text, the team is alerted and the callback clock starts.">
      <SceneSvg />
      <SceneSvg vertical />
      <ol className="hm-ps-labels">
        {steps.map(([a, b]) => (
          <li key={a}>
            <span className="hm-ps-l">{a}</span>
            <span className="hm-ps-s">{b}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

/* ---------------------------------------------------------------- page */

export default function Home() {
  return (
    <div className="hm">
      {/* Hero ------------------------------------------------------------ */}
      <section className="hm-hero" aria-labelledby="hm-h1">
        <div className="hm-haze" aria-hidden>
          <i className="hm-haze-a" />
          <i className="hm-haze-b" />
          <i className="hm-haze-c" />
          <i className="hm-haze-d" />
        </div>
        <div className="hm-dots hm-dots-hl" aria-hidden />
        <div className="hm-dots hm-dots-hr" aria-hidden />
        <div className="hm-frame hm-hero-in">
          <h1 id="hm-h1" className="h-display hm-h1">
            <span className="hm-in" style={d(0)}>
              Every missed call,
            </span>{" "}
            <span className="hm-in" style={d(90)}>
              texted back in seconds.
            </span>
          </h1>
          <p className="hm-hero-sub hm-in" style={d(220)}>
            Win back the jobs that go to the next company when nobody picks up. For heating and cooling companies.{" "}
            <b>Free for 30 days, and we set it up for you.</b>
          </p>
          <div id="hm-hero-cta" className="hm-hero-cta hm-in" style={d(320)}>
            <a href="#book" className="sq-btn sq-btn-dark sq-btn-lg">
              Book a 15-minute setup call
            </a>
            <a href="#tour" className="hm-tlink arrow">
              Watch the 50-second tour
            </a>
          </div>
          <div className="hm-in hm-ps-wrap" style={d(480)}>
            <ProcessScene />
          </div>
          <div id="tour" className="tv-hero hm-in" style={d(600)}>
            <TourPlayer src="/tour.mp4" poster="/tour-poster.jpg" label="50-second tour of ENQOR" />
          </div>
        </div>
      </section>

      {/* Works with ------------------------------------------------------ */}
      <section className="hm-sec" aria-labelledby="hm-works-h">
        <div className="hm-frame">
          <h2 id="hm-works-h" className="hm-centre-line" data-reveal>
            Works with the phone, form and email you already have
          </h2>
          <ul className="hm-grid hm-grid-4">
            {WORKS_WITH.map((w, i) => (
              <li key={w.name} className="hm-cell" data-reveal style={d(i * 70)}>
                <i className="hm-cell-ic" aria-hidden>
                  <Icon name={w.icon} />
                </i>
                <span className="hm-cell-t">{w.name}</span>
                <span className="hm-cell-s">{w.note}</span>
              </li>
            ))}
          </ul>
          <div className="hm-trades">
            <h3 className="hm-trades-h" data-reveal>
              Built for US trades that get the 9 PM call
            </h3>
            <ul className="hm-grid hm-grid-trades" data-reveal style={d(80)}>
              {TRADES.map((t) => (
                <li key={t} className="hm-trade">
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Platform -------------------------------------------------------- */}
      <section id="how" className="hm-sec" aria-labelledby="hm-how-h">
        <div className="hm-frame">
          <header className="hm-head hm-head-c">
            <p className="hm-kicker" data-reveal>
              How ENQOR works
            </p>
            <h2 id="hm-how-h" className="hm-h2" data-reveal style={d(60)}>
              From the first ring
              <br /> to the booked job
            </h2>
            <p className="hm-head-p" data-reveal style={d(120)}>
              Four jobs, done for you on every call, text and form. Pick one to see it.
            </p>
          </header>
          <div data-reveal style={d(160)}>
            <Platform />
          </div>
        </div>
      </section>

      {/* Meet the Leads screen ------------------------------------------- */}
      <section className="hm-sec" aria-labelledby="hm-meet-h">
        <div className="hm-frame">
          <div className="hm-meet">
            <div className="hm-meet-copy">
              <p className="hm-kicker" data-reveal>
                Meet the Leads screen
              </p>
              <h2 id="hm-meet-h" className="hm-h2" data-reveal style={d(60)}>
                Who is waiting,
                <br /> and for how long
              </h2>
              <p className="hm-meet-p" data-reveal style={d(120)}>
                Leads opens on the people nobody has called yet, oldest and most urgent on top, with the minutes left on each callback. Calls, texts and web forms in one
                place, not on someone&apos;s personal phone.
              </p>
              <Link href="/features" className="sq-btn sq-btn-soft arrow" data-reveal style={d(180)}>
                See every feature
              </Link>
            </div>
            <div className="hm-meet-vis" data-reveal style={d(140)}>
              <div className="hm-queue" data-ui role="img" aria-label="Example: three people waiting for a call back, oldest first, with the time left on each.">
                <div className="hm-queue-h">
                  <span>Waiting for a call back</span>
                  <span className="hm-ex-tag">Example</span>
                </div>
                {WAITING.map((w) => (
                  <div key={w.n} className="hm-q-row hm-q-vis">
                    <span className="hm-q-av" aria-hidden>
                      {w.n === "Unknown caller" ? "?" : w.n.split(" ").map((x) => x[0]).join("")}
                      <span className="hm-q-src">{w.src === "Missed call" ? <QIcon k="call" /> : <QIcon k="text" />}</span>
                    </span>
                    <div className="hm-q-who">
                      <p>
                        {w.n} {w.urgent ? <span className="badge badge-hot">Urgent</span> : null}
                      </p>
                      <p className="hm-q-job">
                        <QIcon k={w.job === "No heat" ? "cold" : w.job === "Repair" ? "wrench" : "dots"} /> {w.job}
                      </p>
                    </div>
                    <Ring pct={w.pct} late={w.late} age={w.age} note={w.note} />
                    <span className="hm-q-call" aria-hidden>
                      <QIcon k="call" />
                    </span>
                  </div>
                ))}
                <div className="hm-q-foot">
                  <span className="sq-btn sq-btn-dark">Claim Luis</span>
                  <span className="faint small">Target 15 business min · urgent 10 min</span>
                </div>
              </div>
            </div>
          </div>
          <div className="hm-meet-bar">
            <div>
              <p className="hm-h3">Set up with our help</p>
              <p className="muted">Sign in with an emailed link, name your business, set your hours. We help register your number for business texting, which carriers take one to three weeks to approve. Calls keep ringing your office as they do today.</p>
            </div>
            <a href="#start" className="sq-btn sq-btn-dark sq-btn-lg">
              Get started
            </a>
          </div>
        </div>
      </section>

      {/* Use cases ------------------------------------------------------- */}
      <section className="hm-sec" aria-labelledby="hm-cases-h">
        <div className="hm-frame">
          <header className="hm-head hm-head-c">
            <p className="hm-kicker" data-reveal>
              Four days you&apos;ll recognise
            </p>
            <h2 id="hm-cases-h" className="hm-h2" data-reveal style={d(60)}>
              The calls you would have lost
            </h2>
            <p className="hm-head-p" data-reveal style={d(120)}>
              The same rules on four different days. Every line is what ENQOR sends or logs on the lead.
            </p>
          </header>
          <div data-reveal style={d(160)}>
            <Cases />
          </div>
        </div>
      </section>

      {/* Rules it keeps -------------------------------------------------- */}
      <section className="hm-sec" aria-labelledby="hm-rules-h">
        <div className="hm-frame">
          <header className="hm-head hm-head-c">
            <p className="hm-kicker" data-reveal>
              The rules it keeps
            </p>
            <h2 id="hm-rules-h" className="hm-h2" data-reveal style={d(60)}>
              Texts your customers asked for
            </h2>
            <p className="hm-head-p" data-reveal style={d(120)}>
              Consent is stored with the time and source. One switch pauses every automatic message while staff alerts keep working, and nothing is lost.
            </p>
          </header>
          <dl className="hm-grid hm-grid-5 hm-rules">
            {RULES.map(([ic, v, t], i) => (
              <div key={v} className="hm-rule" data-reveal style={d(i * 70)}>
                <i className="hm-rule-ic" aria-hidden>
                  <Icon name={ic} />
                </i>
                <dt className="hm-rule-v num">{v}</dt>
                <dd className="hm-rule-t">{t}</dd>
              </div>
            ))}
          </dl>
          <div className="hm-rules-foot" data-reveal>
            <Link href="/trust" className="hm-tlink arrow">
              How we handle texting rules
            </Link>
          </div>
        </div>
      </section>

      {/* Calculator ------------------------------------------------------ */}
      <section className="hm-sec" aria-labelledby="hm-calc-h">
        <div className="hm-frame">
          <header className="hm-head hm-head-split">
            <h2 id="hm-calc-h" className="hm-h2" data-reveal>
              What a missed call costs
            </h2>
            <p className="hm-head-p" data-reveal style={d(80)}>
              Put in your own numbers. This is a rough estimate of work at risk, not a promise of what ENQOR will win back.
            </p>
          </header>
          <div data-reveal style={d(120)}>
            <Calculator />
          </div>
        </div>
      </section>

      {/* Book a setup call + founder ------------------------------------ */}
      <section id="book" className="hm-sec" aria-labelledby="hm-book-h">
        <div className="hm-frame bk">
          <div className="bk-intro" data-reveal>
            <p className="hm-kicker">Free for 30 days · we set it up</p>
            <h2 id="hm-book-h" className="hm-h2">Book a 15-minute setup call</h2>
            <p className="hm-head-p">
              On one short screen-share we connect your phone, forward the calls you miss and start your texting registration. Missed calls and
              voicemails are caught from day one; texts to callers start once carriers approve your number, usually in 1–3 weeks. Your free
              30 days start then.
            </p>
            <div className="bk-founder">
              <span className="bk-avatar" aria-hidden>M</span>
              <div>
                <p className="bk-name">Meareg, founder of ENQOR</p>
                <p className="bk-quote">
                  &ldquo;I set up every new customer myself and stay your contact afterwards. If something isn&apos;t right, you deal with me, not
                  a ticket queue.&rdquo;
                </p>
              </div>
            </div>
          </div>
          <div className="bk-card" data-reveal style={d(100)}>
            <BookCallForm />
          </div>
        </div>
      </section>

      {/* FAQ ------------------------------------------------------------- */}
      <section id="faq" className="hm-sec" aria-labelledby="hm-faq-h">
        <div className="hm-frame hm-faq">
          <div className="hm-faq-head">
            <h2 id="hm-faq-h" className="hm-h2" data-reveal>
              Questions
            </h2>
            <p className="muted" data-reveal style={d(80)}>
              Something else? Read the{" "}
              <Link href="/features" className="text-link green">
                features
              </Link>{" "}
              or the{" "}
              <Link href="/trust" className="text-link green">
                texting rules
              </Link>
              .
            </p>
          </div>
          <div className="faq" data-reveal style={d(100)}>
            {FAQ.map(([q, a]) => (
              <details key={q} className="qa">
                <summary>
                  {q}
                  <i className="pm" aria-hidden />
                </summary>
                <p className="muted">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Closing CTA / sign-up ------------------------------------------- */}
      <section id="start" className="hm-close" aria-labelledby="hm-start-h">
        <div className="hm-haze hm-haze-close" aria-hidden>
          <i className="hm-haze-a" />
          <i className="hm-haze-b" />
          <i className="hm-haze-c" />
          <i className="hm-haze-d" />
        </div>
        <div className="hm-dots hm-dots-hl" aria-hidden />
        <div className="hm-dots hm-dots-hr" aria-hidden />
        <div className="hm-frame hm-close-in">
          <h2 id="hm-start-h" className="h-display hm-close-h" data-reveal>
            Set it up before the next cold snap
          </h2>
          <p className="hm-hero-sub" data-reveal style={d(80)}>
            Enter your work email. We&apos;ll send a sign-in link, no password. Name your business and set your hours, and we&apos;ll help you register your number for texting.
          </p>
          <div className="hm-close-form" data-reveal style={d(140)}>
            <SignupForm />
          </div>
          <Link href="/pricing" className="hm-tlink arrow" data-reveal style={d(200)}>
            Or see pricing first
          </Link>
        </div>
      </section>

      <Dock />
    </div>
  );
}

/** Countdown ring: how much of the callback target has been used. */
function Ring({ pct, late, age, note }: { pct: number; late: boolean; age: string; note: string }) {
  const c = 2 * Math.PI * 17;
  return (
    <span className="hm-ring">
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden>
        <circle cx="22" cy="22" r="17" className="hm-ring-t" />
        <circle cx="22" cy="22" r="17" className={late ? "hm-ring-late" : "hm-ring-wait"} strokeDasharray={`${(c * Math.min(pct, 100)) / 100} ${c}`} transform="rotate(-90 22 22)" />
      </svg>
      <span className="hm-ring-txt">
        <b className={`num ${late ? "hm-red" : "hm-orange"}`}>{age}</b>
        <span className="faint num">{note}</span>
      </span>
    </span>
  );
}

function QIcon({ k }: { k: "call" | "text" | "cold" | "wrench" | "dots" }) {
  const p = { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
  if (k === "call") return <svg {...p}><path d="M3 2.5h2.5l1.2 3-1.5 1a8 8 0 0 0 4.3 4.3l1-1.5 3 1.2V13a1 1 0 0 1-1 1A11.5 11.5 0 0 1 2 3.5a1 1 0 0 1 1-1Z" /></svg>;
  if (k === "text") return <svg {...p}><path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v6A1.5 1.5 0 0 1 12 11.5H7l-3 2.5v-2.5A1.5 1.5 0 0 1 2.5 10Z" /></svg>;
  if (k === "cold") return <svg {...p}><path d="M8 1.5v13M2.4 4.8l11.2 6.4M2.4 11.2l11.2-6.4M6 2.8 8 4.5l2-1.7M6 13.2l2-1.7 2 1.7" /></svg>;
  if (k === "wrench") return <svg {...p}><path d="M10.5 2a3.5 3.5 0 0 0-3.3 4.6L2.5 11.3a1.4 1.4 0 0 0 2 2l4.7-4.7A3.5 3.5 0 0 0 14 5.5l-2 2-2-.5-.5-2 2-2a3.5 3.5 0 0 0-1-.1Z" /></svg>;
  return <svg {...p}><circle cx="4" cy="8" r="0.8" /><circle cx="8" cy="8" r="0.8" /><circle cx="12" cy="8" r="0.8" /></svg>;
}
