import type { Metadata } from "next";
import Link from "next/link";
import { PRICE_LINE } from "@/lib/offer";
import "./features.css";
import { AckSwitch, PillarNav, ReportFrag } from "./live";

export const metadata: Metadata = {
  title: { absolute: "Features · ENQOR" },
  description:
    "Missed-call text-back, urgent sorting, a callback clock, polite follow-ups and reports. Everything between the ring and the booking, for heating and cooling companies.",
};

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

type Row = [string, string];

function Rows({ rows }: { rows: Row[] }) {
  return (
    <ul className="ft-rows">
      {rows.map(([h, p], i) => (
        <li key={h} data-reveal style={d(80 + i * 50)}>
          <h3 className="h-xs">{h}</h3>
          <p className="muted">{p}</p>
        </li>
      ))}
    </ul>
  );
}

function Chapter({ id, n, label, title, problem, does }: { id: string; n: string; label: string; title: string; problem: string; does: string }) {
  return (
    <>
      <p className="ft-k" data-reveal>
        <span className="mono">{n}</span>
        <span>{label}</span>
      </p>
      <h2 id={`${id}-h`} className="h-md ft-h" data-reveal style={d(40)}>
        {title}
      </h2>
      <div className="ft-pd" data-reveal style={d(80)}>
        <div>
          <p className="ft-lbl">The problem</p>
          <p className="h-xs ft-prob">{problem}</p>
        </div>
        <div>
          <p className="ft-lbl ft-lbl-g">What ENQOR does</p>
          <p className="ft-does">{does}</p>
        </div>
      </div>
    </>
  );
}

const CONTROLS: Array<{ t: string; p: string; v: React.ReactNode }> = [
  {
    t: "Emergency stop",
    p: "One switch pauses every automatic customer message. Staff alerts keep working and held jobs resume when you switch back.",
    v: (
      <span className="ft-tog" aria-hidden>
        <i />
        Off
      </span>
    ),
  },
  {
    t: "Pause one lead",
    p: "Stop automation on a single customer while you sort it out by phone, then resume.",
    v: <span className="badge badge-warn">Paused</span>,
  },
  {
    t: "Editable templates",
    p: "Every text and email ENQOR sends is yours to rewrite, from the missed-call reply to the quote follow-up.",
    v: <span className="mono ft-var">{"{{first_name}}"}</span>,
  },
  {
    t: "Team roles",
    p: "Owner, admin and staff. Invite technicians and office staff; everyone signs in with an emailed link.",
    v: (
      <span className="ft-roles" aria-hidden>
        <b>Owner</b>
        <b>Admin</b>
        <b>Staff</b>
      </span>
    ),
  },
  {
    t: "More than one business",
    p: "Run separate companies or branches from one account, each with its own number, hours and templates.",
    v: <span className="badge">2 businesses</span>,
  },
  {
    t: "Changes done for you",
    p: "Want different words, hours or people on call? Tell us at any hour. A person replies within one hour and makes the change.",
    v: <span className="badge badge-ok">24/7</span>,
  },
];

const MOMENTS: Array<{ when: string; m: string; without: string; with: string }> = [
  {
    when: "Tue 6:10 PM",
    m: "A call rings out after hours",
    without: "The caller hears voicemail. In the morning there's a number in the call log and no idea what they wanted.",
    with: "They get a text at once saying you'll call at 8:00 AM. The lead is waiting in the morning with their reply attached.",
  },
  {
    when: "Tue 9:00 PM",
    m: "“No heat” arrives by text",
    without: "It sits on the office phone until somebody happens to check it.",
    with: "Marked urgent from the words “no heat”. The reply includes the gas safety line, your team is texted, callback target 10 minutes.",
  },
  {
    when: "Sat 3:40 PM",
    m: "A quote request after you close",
    without: "It waits for Monday in a pile with everything else, if anyone remembers it.",
    with: "Acknowledged with your Monday opening time. The callback clock starts at 8:00 AM, counted in open minutes only.",
  },
  {
    when: "Wed 11:02 AM",
    m: "A customer replies STOP",
    without: "It depends on who reads it, and whether the next follow-up still goes out.",
    with: "Opted out at once with one confirmation. Nothing automatic follows, and the lead shows it, so your team calls instead.",
  },
  {
    when: "Thu 9:15 AM",
    m: "Nobody calls back in 15 minutes",
    without: "Nobody notices until the customer rings again, or doesn't.",
    with: "The team gets a reminder, then an escalation 30 minutes later. Whoever claims the lead stops the reminders for everyone else.",
  },
  {
    when: "Mon all day",
    m: "Storm day, the phone won't stop",
    without: "Callbacks end up on sticky notes, and the same customer calls three times.",
    with: "Every caller gets a reply, no-heat jobs sort to the top, and repeat calls from one number merge into a single lead.",
  },
];

export default function FeaturesPage() {
  return (
    <>
      {/* ------------------------------------------------------------ Hero */}
      <section className="wrap ft-hero" aria-labelledby="ft-h1">
        <div className="ft-hero-top">
          <h1 id="ft-h1" className="h-display ft-h1">
            From ring to booking.
          </h1>
        </div>
        <div className="ft-hero-row">
          <div className="ft-hero-copy" data-reveal style={d(120)}>
            <p className="lead">
              Everything between a missed call and a booked job: the reply, the alert, the callback clock and the
              follow-up. Run by your hours and your rules.
            </p>
            <div className="ft-act">
              <Link href="/#start" className="sq-btn sq-btn-dark sq-btn-lg arrow">
                Get started
              </Link>
              <Link href="/pricing" className="sq-btn sq-btn-soft sq-btn-lg">
                See pricing
              </Link>
            </div>
          </div>
          <div className="ft-hero-nav" data-reveal style={d(180)}>
            <p className="frag-k">Jump to</p>
            <PillarNav />
          </div>
        </div>

        <div className="canvas ft-flow" data-reveal style={d(220)} aria-label="One lead, first ten minutes">
          <div className="tiles" aria-hidden>
            {Array.from({ length: 24 }, (_, i) => (
              <span key={i} className={`t t${(i * 3 + (i >> 2)) % 5}`} />
            ))}
          </div>
          <ol className="ft-flow-in">
            <li className="ft-flow-c" data-ui>
              <p className="ft-flow-h">
                <span className="mono">01</span> Capture <span className="mono faint">9:40:00 PM</span>
              </p>
              <p className="num ft-big">(614) 555-0142</p>
              <p className="sms sms-in ft-sms-s">No heat and the baby&apos;s room is 58°. Can anyone come tonight?</p>
              <p className="ft-line faint">New text · lead created</p>
            </li>
            <li className="ft-flow-c" data-ui>
              <p className="ft-flow-h">
                <span className="mono">02</span> Respond <span className="mono faint">9:40:04</span>
              </p>
              <p className="ft-line">
                <span className="badge badge-hot">Urgent</span>
                <span className="badge">No heat</span>
              </p>
              <p className="sms sms-out ft-sms-s">We&apos;ve flagged your request as urgent and our on-call team has been alerted.</p>
              <p className="ft-line faint">
                <i className="dot dot-live" /> Team texted
              </p>
            </li>
            <li className="ft-flow-c" data-ui>
              <p className="ft-flow-h">
                <span className="mono">03</span> Follow up <span className="mono faint">9:41:05</span>
              </p>
              <p className="ft-line">
                <b>Callback due</b> <span className="mono">9:50 PM</span>
              </p>
              <div className="meter" aria-hidden>
                <span style={{ width: "14%" }} />
              </div>
              <p className="ft-line faint">
                <i className="dot dot-live" /> Sam claimed this lead
              </p>
            </li>
            <li className="ft-flow-c" data-ui>
              <p className="ft-flow-h">
                <span className="mono">04</span> Measure <span className="mono faint">Wed</span>
              </p>
              <p className="ft-line">
                <span className="badge badge-ok">Booked</span> <b className="num">$389</b>
              </p>
              <p className="ft-line faint">First reply 0:21 · first person 6 min</p>
              <p className="ft-line faint">Example data</p>
            </li>
          </ol>
        </div>
      </section>

      {/* ---------------------------------------------------- 01 Capture */}
      <section id="capture" className="sec wrap ft-ch" aria-labelledby="capture-h">
        <div className="ft-pair ft-pair-a">
          <div className="ft-copy">
            <Chapter
              id="capture"
              n="01"
              label="Capture"
              title="Nothing rings out unanswered"
              problem="A missed call leaves a number in the log and nothing else. By the time someone calls back, the job may be gone."
              does="Every call, text and website form becomes a lead with a reply already sent. Your office phone still rings first."
            />
            <Rows
              rows={[
                ["Missed-call text-back", "Your phone rings as it does today. If nobody answers, your phone company sends the call to us and the caller gets a text from your business name at once."],
                ["Inbound texts", "A text to your business number becomes a lead, message attached, ready for a reply."],
                ["Hosted form and API", "Each business gets an enquiry page, plus an endpoint your existing website form can post to."],
                ["No duplicates", "A repeat call or form from the same phone or email within 30 days joins the open lead."],
              ]}
            />
          </div>

          <div className="ft-ev" data-reveal style={d(120)}>
            <div className="canvas ft-cap">
              <div className="tiles" aria-hidden>
                {Array.from({ length: 24 }, (_, i) => (
                  <span key={i} className={`t t${(i * 7 + 1) % 5}`} />
                ))}
              </div>
              <div className="ft-cap-in">
                <div className="frag ft-phone" data-ui>
                  <div className="ft-frag-top">
                    <p className="frag-k">
                      <i className="dot dot-live" /> Conversation · (614) 555-0142
                    </p>
                    <span className="mono faint">Tue</span>
                  </div>
                  <p className="ft-sys">
                    <span className="mono">9:40:00 PM</span> Call rang out · not answered
                  </p>
                  <p className="sms sms-out">
                    Hi, this is Northside Heating &amp; Air. Sorry we missed your call! How can we help? Reply here or
                    we&apos;ll call you back tomorrow at 8:00 AM. Reply STOP to opt out.
                  </p>
                  <p className="ft-stamp mono">Sent 9:40:21 PM</p>
                  <p className="sms sms-in">Furnace is blowing cold air. Can someone come tomorrow?</p>
                  <p className="ft-stamp ft-stamp-l mono">Received 9:42 PM</p>
                </div>

                <div className="frag ft-merge" data-ui>
                  <div className="ft-frag-top">
                    <p className="frag-k">Lead · Dana Ruiz</p>
                    <span className="badge badge-ok">Merged</span>
                  </div>
                  <ul className="ft-src">
                    <li>
                      <span className="mono">Tue 9:40 PM</span>
                      <span>Missed call</span>
                    </li>
                    <li>
                      <span className="mono">Wed 7:12 AM</span>
                      <span>Website form</span>
                    </li>
                  </ul>
                  <p className="faint small">Same phone within 30 days · one lead, one clock</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------- 02 Respond */}
      <section id="respond" className="ft-band band-paper ft-ch" aria-labelledby="respond-h">
        <div className="wrap ft-pair ft-pair-b">
          <div className="ft-ev ft-ev-l" data-reveal style={d(120)}>
            <div className="frag ft-inbox" data-ui>
              <div className="ft-frag-top">
                <p className="frag-k">Leads · waiting now</p>
                <div className="ft-mini-tabs" aria-hidden>
                  <span className="on">All 4</span>
                  <span>Urgent 2</span>
                  <span>Mine</span>
                </div>
              </div>
              <ul className="ft-alerts">
                <li className="hot">
                  <div className="ft-al-top">
                    <b>Dana Ruiz</b>
                    <span className="badge badge-hot">Urgent</span>
                    <span className="badge">No heat</span>
                  </div>
                  <p>
                    &ldquo;Furnace stopped, <mark>no heat</mark> and the baby&apos;s room is 58°&rdquo;
                  </p>
                  <div className="ft-tc">
                    <span>9:40 PM in</span>
                    <span>9:40 reply sent</span>
                    <span className="hot">due 9:50</span>
                  </div>
                </li>
                <li className="hot">
                  <div className="ft-al-top">
                    <b>(614) 555-0187</b>
                    <span className="badge badge-hot">Urgent</span>
                    <span className="badge">Repair</span>
                  </div>
                  <p>
                    &ldquo;<mark>CO alarm</mark> going off near the furnace room&rdquo;
                  </p>
                  <div className="ft-tc">
                    <span>9:52 PM in</span>
                    <span>9:52 reply sent</span>
                    <span className="hot">due 10:02</span>
                  </div>
                </li>
                <li>
                  <div className="ft-al-top">
                    <b>Priya Shah</b>
                    <span className="badge">Maintenance</span>
                  </div>
                  <p>&ldquo;Looking to book a spring AC tune-up&rdquo;</p>
                  <div className="ft-tc">
                    <span>8:15 PM in</span>
                    <span>due 8:15 AM</span>
                  </div>
                </li>
                <li>
                  <div className="ft-al-top">
                    <b>Marcus Lee</b>
                    <span className="badge">New system</span>
                  </div>
                  <p>&ldquo;Quote for replacing a 20-year-old furnace?&rdquo;</p>
                  <div className="ft-tc">
                    <span>7:58 PM in</span>
                    <span>due 8:15 AM</span>
                  </div>
                </li>
              </ul>
            </div>
            <div className="ft-ev-row">
              <AckSwitch />
              <div className="frag ft-staff" data-ui>
                <p className="frag-k">
                  <i className="dot dot-live" /> Team text · 9:40 PM
                </p>
                <p>
                  New urgent enquiry: Dana Ruiz (No heat) via text. <span className="mono">(614) 555-0142</span>
                </p>
                <p className="ft-link">Open lead →</p>
              </div>
            </div>
          </div>

          <div className="ft-copy">
            <Chapter
              id="respond"
              n="02"
              label="Respond"
              title="The urgent ones go first"
              problem="A no-heat call at 9 PM and a tune-up request look the same in a voicemail box."
              does="ENQOR reads every enquiry for emergency words, guesses the job type, replies in the right tone and tells your team straight away."
            />
            <Rows
              rows={[
                ["Urgent sorting", "Gas smell, carbon monoxide, no heat, no cooling and similar words mark a lead urgent. The keyword list is yours to edit."],
                ["The right reply", "Acknowledgements change for open hours, closed hours and urgent jobs, by text or email."],
                ["Gas safety line", "Urgent replies tell the customer to leave the home and call 911 or the gas utility if they smell gas."],
                ["Team alerts", "Everyone you invite gets a text or email for new leads, and every customer reply is forwarded."],
              ]}
            />
          </div>
        </div>
      </section>

      {/* -------------------------------------------------- 03 Follow up */}
      <section id="follow-up" className="sec wrap ft-ch" aria-labelledby="follow-up-h">
        <div className="ft-pair ft-pair-c">
          <div className="ft-copy">
            <Chapter
              id="follow-up"
              n="03"
              label="Follow up"
              title="A clock on every callback"
              problem="Everyone assumes someone else called back. Quotes go out and nobody checks in."
              does="Each lead gets a callback target, a reminder when it slips, and follow-ups that wait their turn."
            />
            <Rows
              rows={[
                ["Callback clock", "15 minutes, counted only while you're open. Urgent leads get 10 real minutes at any hour."],
                ["Claim the lead", "“I'll handle this” gives the lead to one person and stops reminders for everyone else."],
                ["Reminder, then escalation", "Miss the target and the team hears. Thirty minutes later, an escalation."],
                ["Follow-ups and quotes", "One text 24 hours later if nobody has reached them. An optional quote sequence at 24 hours, 72 hours and 7 days."],
                ["Manners built in", "Quiet hours 8 PM to 8 AM, nothing on Sundays, one follow-up text a day, and STOP is final."],
              ]}
            />
          </div>

          <div className="ft-ev ft-ev-wide" data-reveal style={d(120)}>
            <div className="frag ft-clock" data-ui>
              <div className="ft-frag-top">
                <p className="frag-k">Callback clock · Marcus Lee</p>
                <span className="badge badge-warn">
                  <i className="dot dot-wait" />
                  &nbsp;Waiting
                </span>
              </div>
              <div className="ft-clock-row">
                <p className="ft-clock-v num">
                  11<span>:</span>48
                </p>
                <div className="ft-clock-m">
                  <div className="meter" aria-hidden>
                    <span className="waiting" style={{ width: "22%" }} />
                  </div>
                  <p className="faint small">of 15 open minutes left · reminder at 8:15 AM, escalation at 8:45 AM</p>
                </div>
                <span className="sq-btn sq-btn-dark ft-claim">I&apos;ll handle this</span>
              </div>
            </div>

            <div className="frag ft-jobs" data-ui>
              <div className="ft-frag-top">
                <p className="frag-k">Automation · Marcus Lee · quote $7,940 (example)</p>
                <span className="mono faint">5 jobs</span>
              </div>
              <table className="ft-jt">
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Job</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="mono">Fri 8:15 AM</td>
                    <td>
                      Team reminder
                      <span className="faint">Not contacted yet (15 min)</span>
                    </td>
                    <td>
                      <span className="badge badge-ok">Sent</span>
                    </td>
                  </tr>
                  <tr>
                    <td className="mono">Fri 8:45 AM</td>
                    <td>
                      Escalation
                      <span className="faint">Call logged by Sam at 8:21 AM</span>
                    </td>
                    <td>
                      <span className="badge ft-b-x">Cancelled</span>
                    </td>
                  </tr>
                  <tr className="ft-jt-hi">
                    <td className="mono">
                      Sun 10:05 AM
                      <span className="ft-arrow">→ Mon 8:00 AM</span>
                    </td>
                    <td>
                      Quote text · 24 h
                      <span className="faint">No follow-ups on Sundays</span>
                    </td>
                    <td>
                      <span className="badge badge-warn">Held</span>
                    </td>
                  </tr>
                  <tr>
                    <td className="mono">Tue 10:05 AM</td>
                    <td>
                      Quote email · 72 h
                      <span className="faint">Customer replied Mon 9:12 AM</span>
                    </td>
                    <td>
                      <span className="badge ft-b-x">Cancelled</span>
                    </td>
                  </tr>
                  <tr>
                    <td className="mono">Sat 10:05 AM</td>
                    <td>
                      Quote text · 7 days
                      <span className="faint">A person takes it from here</span>
                    </td>
                    <td>
                      <span className="badge ft-b-x">Cancelled</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------- 04 Measure */}
      <section id="measure" className="sec wrap ft-ch" aria-labelledby="measure-h">
        <div className="ft-pair ft-pair-d">
          <div className="ft-ev ft-ev-l" data-reveal style={d(120)}>
            <div className="canvas ft-meas">
              <div className="tiles" aria-hidden>
                {Array.from({ length: 24 }, (_, i) => (
                  <span key={i} className={`t t${(i * 2 + (i >> 3)) % 5}`} />
                ))}
              </div>
              <div className="ft-meas-in">
                <ReportFrag />
                <div className="frag ft-lost" data-ui>
                  <p className="frag-k">Why leads were lost · example</p>
                  <ul>
                    {(
                      [
                        ["Went elsewhere", 7],
                        ["No response", 5],
                        ["Price", 4],
                        ["Timing", 2],
                        ["Not a fit", 1],
                      ] as const
                    ).map(([k, v]) => (
                      <li key={k}>
                        <span>{k}</span>
                        <span className="ft-lost-bar" aria-hidden>
                          <i style={{ width: `${(v / 7) * 100}%` }} />
                        </span>
                        <span className="num">{v}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>

          <div className="ft-copy">
            <Chapter
              id="measure"
              n="04"
              label="Measure"
              title="See what the phone was worth"
              problem="You know the phone was busy. You don't know how many calls turned into jobs, or why the rest didn't."
              does="Reports show where enquiries came from, how fast you answered, what was booked and what follow-ups won back."
            />
            <Rows
              rows={[
                ["Speed", "Median first reply and median time to a real person, over 7, 30 or 90 days."],
                ["Missed calls", "How many calls rang out, and how many of those you called back or heard from."],
                ["Sources", "Enquiries by source, each with its booked rate: calls, texts, forms and manual entries."],
                ["Booked and recovered", "Booked count and value, plus the value booked after an automatic follow-up."],
                ["Lost reasons", "Price, went elsewhere, no response, timing: see which ones keep coming up."],
              ]}
            />
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------- Controls */}
      <section className="sec wrap ft-ctl" aria-labelledby="ctl-h">
        <div className="ft-ctl-head">
          <h2 id="ctl-h" className="h-md" data-reveal>
            You stay in charge
          </h2>
          <p className="lead muted" data-reveal style={d(60)}>
            Automation that knows when to step back. Every switch lives in Settings, and none of them needs a call to us.
          </p>
        </div>
        <ul className="ft-ll">
          {CONTROLS.map((c, i) => (
            <li key={c.t} data-reveal style={d(i * 50)}>
              <span className="mono ft-ll-i">{String(i + 1).padStart(3, "0")}</span>
              <h3 className="h-sm">{c.t}</h3>
              <p className="muted">{c.p}</p>
              <span className="ft-ll-v">{c.v}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* -------------------------------------------------- Comparison */}
      <section className="sec wrap" aria-labelledby="cmp-h">
        <div className="sec-head">
          <h2 id="cmp-h" className="h-md" data-reveal>
            Six moments, two outcomes
          </h2>
          <p className="lead muted" data-reveal style={d(60)}>
            The same week at the same company. The only difference is what happens when nobody can pick up.
          </p>
        </div>
        <div className="ft-cmp-wrap" data-reveal style={d(100)}>
          <table className="ft-cmp">
            <caption className="sr-only">What happens without and with ENQOR</caption>
            <thead>
              <tr>
                <th scope="col">Moment</th>
                <th scope="col">Without ENQOR</th>
                <th scope="col" className="ft-cmp-with">
                  With ENQOR
                </th>
              </tr>
            </thead>
            <tbody>
              {MOMENTS.map((r, i) => (
                <tr key={r.m}>
                  <th scope="row">
                    <span className="mono faint">
                      {String(i + 1).padStart(2, "0")} · {r.when}
                    </span>
                    <span className="ft-cmp-m">{r.m}</span>
                  </th>
                  <td data-k="Without ENQOR">
                    <div className="ft-cmp-c">
                      <span className="ft-cmp-x" aria-hidden />
                      <span>{r.without}</span>
                    </div>
                  </td>
                  <td data-k="With ENQOR" className="ft-cmp-with">
                    <div className="ft-cmp-c">
                      <span className="ft-cmp-ok" aria-hidden />
                      <span>{r.with}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ------------------------------------------------------- Close */}
      <section className="band-night ft-close" aria-labelledby="close-h">
        <div className="wrap ft-close-in">
          <div data-reveal>
            <h2 id="close-h" className="h-md">
              Answer tonight&apos;s calls
            </h2>
            <p className="lead faint">
              You fill in one form, about 5 minutes, and turn on forwarding on your phone, about 1 minute. We do the
              rest. {PRICE_LINE}, with no setup fee.
            </p>
          </div>
          <div className="ft-close-act" data-reveal style={d(80)}>
            <Link href="/#start" className="sq-btn sq-btn-light sq-btn-lg arrow">
              Get started
            </Link>
            <Link href="/trust" className="sq-btn sq-btn-ghost sq-btn-lg">
              How we text politely
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
