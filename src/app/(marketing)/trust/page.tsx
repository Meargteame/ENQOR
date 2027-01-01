import type { Metadata } from "next";
import Link from "next/link";
import "./trust.css";

export const metadata: Metadata = {
  title: { absolute: "Trust · ENQOR" },
  description:
    "How ENQOR texts your customers: only people who contacted you or agreed to texts, no follow-ups during quiet hours, and never after STOP. Plus how each business's data is kept apart.",
};

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

type Row = [string, string];

function Rows({ rows }: { rows: Row[] }) {
  return (
    <ul className="tr-rows">
      {rows.map(([h, p], i) => (
        <li key={h} data-reveal style={d(60 + i * 50)}>
          <h3 className="h-xs">{h}</h3>
          <p className="muted">{p}</p>
        </li>
      ))}
    </ul>
  );
}

/* --------------------------------------------------- 24-hour dial (SVG) */
const C = 160;
const R = 128;
function pt(hour: number, r: number) {
  const a = (hour / 24) * Math.PI * 2 - Math.PI / 2;
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
}
function arc(from: number, to: number, r0: number, r1: number) {
  const span = ((to - from + 24) % 24) / 24;
  const large = span > 0.5 ? 1 : 0;
  const [x0, y0] = pt(from, r1);
  const [x1, y1] = pt(to, r1);
  const [x2, y2] = pt(to, r0);
  const [x3, y3] = pt(from, r0);
  return `M${x0} ${y0} A${r1} ${r1} 0 ${large} 1 ${x1} ${y1} L${x2} ${y2} A${r0} ${r0} 0 ${large} 0 ${x3} ${y3} Z`;
}

function Dial() {
  const ticks = Array.from({ length: 96 }, (_, i) => i / 4);
  const events = [
    { h: 21 + 40 / 60, c: "#1450e6", k: "21:40" },
    { h: 22, c: "#ed9b54", k: "22:00" },
    { h: 8, c: "#1450e6", k: "08:00" },
  ];
  return (
    <svg viewBox="0 0 320 320" className="tr-dial" role="img" aria-label="24-hour clock. Quiet hours shaded from 8 PM to 8 AM; open hours 8 AM to 5 PM.">
      <circle cx={C} cy={C} r={R + 14} fill="#fff" stroke="#e5e7eb" />
      <path d={arc(20, 8, R - 30, R)} fill="#ece8df" />
      <path d={arc(8, 17, R - 30, R - 22)} fill="#a9bde8" />
      {ticks.map((h) => {
        const major = h % 6 === 0;
        const hourTick = Number.isInteger(h);
        const [x0, y0] = pt(h, R + 13);
        const [x1, y1] = pt(h, R + (major ? 4 : hourTick ? 8 : 11));
        return <line key={h} x1={x0} y1={y0} x2={x1} y2={y1} stroke={major ? "#000" : "#9aa0a8"} strokeWidth={major ? 1.4 : 0.8} />;
      })}
      {[0, 6, 12, 18].map((h) => {
        const [x, y] = pt(h, R - 46);
        return (
          <text key={h} x={x} y={y + 4} textAnchor="middle" fontSize="12" fill="#6b7079" className="tr-dial-t">
            {String(h).padStart(2, "0")}
          </text>
        );
      })}
      {events.map((e) => {
        const [x, y] = pt(e.h, R - 15);
        return <rect key={e.k} x={x - 5} y={y - 5} width="10" height="10" fill={e.c} stroke="#fff" strokeWidth="2" />;
      })}
      <text x={C} y={C - 6} textAnchor="middle" fontSize="13" fill="#6b7079">
        Quiet hours
      </text>
      <text x={C} y={C + 20} textAnchor="middle" fontSize="22" fill="#000" className="tr-dial-t" fontWeight="500">
        20:00–08:00
      </text>
    </svg>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const FAQ: Array<[string, string]> = [
  [
    "Who will ENQOR text?",
    "People who contacted your business. A caller you missed gets one text-back, someone who texted you gets a reply, and a website enquiry gets texts only if they ticked the SMS consent box.",
  ],
  [
    "What happens when someone replies STOP?",
    "They are opted out straight away and every pending automatic text to them is cancelled. Plain-language requests like “don't text me” or “remove me” count too. START opts them back in.",
  ],
  [
    "Will it text my customers at night?",
    "Only an instant reply to someone who just called or texted you. Follow-ups wait for the end of quiet hours (8 PM to 8 AM by default), skip Sundays, and never go out more than once a day per lead.",
  ],
  [
    "Can I stop everything at once?",
    "Yes. The emergency stop in Settings pauses every automatic customer message for your business. Staff alerts keep working, and held messages resume when you switch it back.",
  ],
  [
    "Can other ENQOR customers see my leads?",
    "No. Each business's leads, messages and settings are kept apart by row-level security in the database, and your team only sees businesses they've been invited to.",
  ],
  [
    "Is my business registered to text?",
    "Yes. We register your business with US phone carriers in its own name before the first text goes out. Your EIN is stored encrypted, used only for that, and deleted once you're approved.",
  ],
];

export default function TrustPage() {
  return (
    <>
      {/* ------------------------------------------------------------ Hero */}
      <section className="wrap tr-hero" aria-labelledby="tr-h1">
        <div className="tr-hero-copy">
          <h1 id="tr-h1" className="h-display tr-h1">
            Polite <br />
            by default.
          </h1>
          <p className="lead muted tr-hero-lead">
            ENQOR texts people who contacted you or agreed to hear from you, follows up at hours a person would, and stops the moment they ask. The rules
            are on from day one, and you can see every message it sent.
          </p>
          <nav className="tr-jump" aria-label="On this page" data-reveal style={d(180)}>
            <a href="#consent">
              <span className="mono">01</span> Consent and STOP
            </a>
            <a href="#quiet">
              <span className="mono">02</span> Quiet hours
            </a>
            <a href="#data">
              <span className="mono">03</span> Your data
            </a>
          </nav>
        </div>

        <div className="canvas tr-hero-c" data-reveal style={d(160)}>
          <div className="tiles" aria-hidden>
            {Array.from({ length: 24 }, (_, i) => (
              <span key={i} className={`t t${(i * 5 + (i >> 1)) % 5}`} />
            ))}
          </div>
          <div className="frag tr-rules" data-ui>
            <div className="tr-frag-top">
              <p className="frag-k">Settings · Messaging rules</p>
              <span className="badge badge-ok">Defaults</span>
            </div>
            <dl>
              <div>
                <dt>Quiet hours</dt>
                <dd className="mono">20:00 → 08:00</dd>
              </div>
              <div>
                <dt>Follow-ups on Sundays</dt>
                <dd>
                  <span className="tr-sw" data-on="false" aria-hidden>
                    <i />
                  </span>
                  Off
                </dd>
              </div>
              <div>
                <dt>Follow-up texts per lead, per day</dt>
                <dd className="mono">1</dd>
              </div>
              <div>
                <dt>STOP and plain-language opt-out</dt>
                <dd>Always on</dd>
              </div>
              <div>
                <dt>Instant reply to a new caller</dt>
                <dd>Any hour</dd>
              </div>
              <div className="tr-rules-stop">
                <dt>
                  Emergency stop
                  <span className="faint small">Pause every automatic customer message</span>
                </dt>
                <dd>
                  <span className="tr-sw" data-on="false" aria-hidden>
                    <i />
                  </span>
                  Off
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------- 01 Consent */}
      <section id="consent" className="sec wrap tr-ch" aria-labelledby="consent-h">
        <div className="tr-pair tr-pair-a">
          <div className="tr-copy">
            <p className="tr-k" data-reveal>
              <span className="mono">01</span>
              <span>Consent and STOP</span>
            </p>
            <h2 id="consent-h" className="h-md tr-h" data-reveal style={d(40)}>
              Only people who asked
            </h2>
            <p className="tr-intro" data-reveal style={d(80)}>
              Every customer ENQOR texts either contacted you first or agreed to texts, and every one of them can end it with a word.
            </p>
            <Rows
              rows={[
                ["They started it", "A missed-call text-back only goes to someone who just called you. A text reply only goes to someone who texted you."],
                ["Consent on the record", "Website forms carry an SMS consent box. The exact consent text, the time and the source are stored on the lead."],
                ["STOP, in plain words", "STOP, UNSUBSCRIBE and phrases like “don't text me” or “remove me” opt the customer out at once."],
                ["One confirmation, then nothing", "They hear once that they're unsubscribed. Pending texts are cancelled. START opts them back in."],
              ]}
            />
          </div>

          <div className="tr-ev" data-reveal style={d(120)}>
            <div className="frag tr-consent" data-ui>
              <div className="tr-frag-top">
                <p className="frag-k">Lead · Dana Ruiz · SMS consent</p>
                <span className="badge badge-ok">Recorded</span>
              </div>
              <div className="tr-check">
                <span className="tr-box" aria-hidden>
                  <svg viewBox="0 0 12 12" width="12" height="12">
                    <path d="M2 6.5 5 9l5-6" fill="none" stroke="#fff" strokeWidth="2" />
                  </svg>
                </span>
                <p>
                  I agree to receive text messages from Northside Heating &amp; Air about my request. Reply STOP to opt
                  out.
                </p>
              </div>
              <dl className="tr-kv">
                <div>
                  <dt>Consent text</dt>
                  <dd>Stored word for word</dd>
                </div>
                <div>
                  <dt>Time</dt>
                  <dd className="mono">2026-11-18 07:12:04</dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>Website form</dd>
                </div>
              </dl>
            </div>

            <div className="frag tr-thread" data-ui>
              <p className="frag-k">Conversation · (614) 555-0142</p>
              <p className="sms sms-out">
                Hi Dana, Northside Heating &amp; Air here following up on your request. Still need help? Reply here and
                we&apos;ll get you booked in. Reply STOP to opt out.
              </p>
              <p className="sms sms-in">all sorted thanks, please don&apos;t text me again</p>
              <p className="tr-sys">
                <span className="badge badge-dark">Opted out</span>
                <span>Plain-language request · 2 pending texts cancelled</span>
              </p>
              <p className="sms sms-out">
                You&apos;ve been unsubscribed from Northside Heating &amp; Air texts. No more messages will be sent.
              </p>
              <p className="tr-end mono">No further automatic messages</p>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------ 02 Quiet */}
      <section id="quiet" className="sec wrap tr-ch" aria-labelledby="quiet-h">
        <div className="tr-quiet-head">
          <p className="tr-k" data-reveal>
            <span className="mono">02</span>
            <span>Quiet hours</span>
          </p>
          <h2 id="quiet-h" className="h-md" data-reveal style={d(40)}>
            Texts at a decent hour
          </h2>
        </div>

        <div className="tr-quiet">
          <div className="canvas tr-quiet-c" data-reveal style={d(80)}>
            <div className="tiles" aria-hidden>
              {Array.from({ length: 24 }, (_, i) => (
                <span key={i} className={`t t${(i * 4 + 2) % 5}`} />
              ))}
            </div>
            <div className="tr-quiet-in">
              <div className="frag tr-dial-f" data-ui>
                <div className="tr-frag-top">
                  <p className="frag-k">One night · Tue → Wed</p>
                  <span className="mono faint">24 h</span>
                </div>
                <Dial />
                <ul className="tr-legend">
                  <li>
                    <i className="tr-sq tr-sq-g" />
                    <span className="mono">21:40</span>
                    <span>Instant reply to a caller · sent</span>
                  </li>
                  <li>
                    <i className="tr-sq tr-sq-w" />
                    <span className="mono">22:00</span>
                    <span>24 h follow-up due · held</span>
                  </li>
                  <li>
                    <i className="tr-sq tr-sq-g" />
                    <span className="mono">08:00</span>
                    <span>Held follow-up released</span>
                  </li>
                </ul>
              </div>

              <div className="frag tr-week" data-ui>
                <p className="frag-k">Follow-up window · default week</p>
                <div className="tr-week-grid" role="img" aria-label="Follow-ups may go out 8 AM to 8 PM Monday to Saturday, never on Sunday.">
                  {DAYS.map((day) => (
                    <div key={day} className={day === "Sun" ? "tr-day tr-day-off" : "tr-day"}>
                      <span className="tr-day-bar">
                        <i />
                      </span>
                      <span className="tr-day-k">{day}</span>
                    </div>
                  ))}
                </div>
                <p className="tr-week-cap small faint">
                  <i className="tr-sq tr-sq-o" /> Follow-ups may send <span className="mono">08–20</span>
                  <i className="tr-sq tr-sq-q" /> Quiet
                </p>
              </div>
            </div>
          </div>

          <div className="tr-quiet-copy">
            <p className="tr-intro" data-reveal style={d(80)}>
              Automatic follow-ups wait for a decent hour. A reply to someone who just called is the one thing that goes
              out at once, because they&apos;re expecting it.
            </p>
            <dl className="tr-spec">
              {(
                [
                  ["Quiet hours", "8 PM – 8 AM", "Follow-ups that fall due overnight wait until morning."],
                  ["Sundays", "No follow-ups", "Anything due on Sunday moves to Monday morning."],
                  ["Daily cap", "1 text a day", "At most one automatic follow-up text per lead per day."],
                  ["Instant replies", "Any hour", "Someone who just called or texted gets an answer right away."],
                  ["Emergency stop", "One switch", "Pauses every automatic customer message. Nothing is lost."],
                  ["Pause one lead", "Per lead", "Stop automation for one customer, resume when ready."],
                ] as const
              ).map(([k, v, p], i) => (
                <div key={k} data-reveal style={d(100 + i * 40)}>
                  <dt>{k}</dt>
                  <dd>
                    <b>{v}</b>
                    <span className="muted">{p}</span>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="faint small tr-note">Quiet hours and the Sunday rule are both configurable in Settings.</p>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------- 03 Data */}
      <section id="data" className="tr-band band-paper tr-ch" aria-labelledby="data-h">
        <div className="wrap tr-pair tr-pair-b">
          <div className="tr-ev tr-ev-l" data-reveal style={d(120)}>
            <div className="frag tr-log" data-ui>
              <div className="tr-frag-top">
                <p className="frag-k">History · Marcus Lee</p>
                <span className="mono faint">7 events</span>
              </div>
              <ol>
                {(
                  [
                    ["Mon 7:58 PM", "Customer", "Enquiry via website form · SMS consent recorded"],
                    ["Mon 7:58 PM", "ENQOR", "Acknowledgement text sent (closed hours)"],
                    ["Mon 7:58 PM", "ENQOR", "Team alerted: Sam, Ava"],
                    ["Tue 8:06 AM", "Sam", "Claimed the lead"],
                    ["Tue 8:11 AM", "Sam", "Call logged · reached, visit booked"],
                    ["Wed 9:30 AM", "Customer", "Replied: “Thursday afternoon works”"],
                    ["Thu 4:30 PM", "Ava", "Status → Quote sent · $7,940 (example)"],
                  ] as const
                ).map(([t, who, what], i) => (
                  <li key={i} className={who === "ENQOR" ? "tr-log-sys" : who === "Customer" ? "tr-log-cus" : undefined}>
                    <span className="mono tr-log-t">{t}</span>
                    <span className="tr-log-who">{who}</span>
                    <span>{what}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          <div className="tr-copy">
            <p className="tr-k" data-reveal>
              <span className="mono">03</span>
              <span>Your data</span>
            </p>
            <h2 id="data-h" className="h-md tr-h" data-reveal style={d(40)}>
              Your leads stay yours
            </h2>
            <p className="tr-intro" data-reveal style={d(80)}>
              Each business is walled off from every other, and everything ENQOR does is written down on the lead.
            </p>
            <div className="tr-cells">
              {(
                [
                  ["Kept apart", "Row-level security in the database isolates each business's leads, messages and settings."],
                  ["Written down", "Every message and event, from the first reply to the last status change, is logged on the lead's history."],
                  ["Checked at the door", "In live mode, incoming calls and texts must carry a valid Twilio signature."],
                  ["Right people only", "Owner, admin and staff roles. Your team signs in with an emailed link, no shared passwords."],
                ] as const
              ).map(([h, p], i) => (
                <div key={h} data-reveal style={d(100 + i * 50)}>
                  <h3 className="h-xs">{h}</h3>
                  <p className="muted">{p}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------- Never do */}
      <section className="band-night tr-never" aria-labelledby="never-h">
        <div className="wrap tr-never-in">
          <div className="tr-never-head" data-reveal>
            <h2 id="never-h" className="h-md">
              What we never do
            </h2>
            <p className="faint">Not settings you have to find. This is how the product works.</p>
          </div>
          <ol className="tr-never-list">
            {(
              [
                ["Text a stranger", "No texts to anyone who hasn't contacted your business or agreed to texts."],
                ["Follow up overnight", "No automatic follow-ups between 8 PM and 8 AM, and none on Sundays."],
                ["Text after STOP", "One confirmation, then nothing automatic, until they text START."],
              ] as const
            ).map(([h, p], i) => (
              <li key={h} data-reveal style={d(i * 80)}>
                <span className="mono tr-never-i">{String(i + 1).padStart(3, "0")}</span>
                <h3 className="h-sm">
                  <span className="tr-never-no">Never</span> {h.charAt(0).toLowerCase() + h.slice(1)}
                </h3>
                <p className="faint">{p}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* -------------------------------------------------------- FAQ */}
      <section className="sec wrap tr-faq" aria-labelledby="tr-faq-h">
        <div className="tr-faq-head">
          <h2 id="tr-faq-h" className="h-md" data-reveal>
            Questions
          </h2>
          <p className="muted" data-reveal style={d(60)}>
            Something else? See <Link href="/features" className="text-link green">every feature</Link> or{" "}
            <Link href="/get-started" className="text-link green">
              ask us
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
    </>
  );
}
