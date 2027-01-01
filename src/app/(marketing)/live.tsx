"use client";
import Link from "next/link";
import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { guessServiceType, renderTemplate } from "@/lib/workflows/rules";
import { CALC_DEFAULTS, planOf, usd, yearlyTotal, type Plan } from "@/lib/offer";
import { requestCallAction } from "./start-action";

const COMPANY = "Northside Heating & Air";
const T = DEFAULT_SETTINGS.templates;

const SERVICE_LABEL: Record<string, string> = {
  no_heat: "No heat",
  no_cool: "No cooling",
  repair: "Repair",
  replacement: "New system or replacement",
  maintenance: "Maintenance",
  other: "Something else",
};

/** Small "Example" tag for every fragment that shows sample data. */
function Ex({ children = "Example" }: { children?: React.ReactNode }) {
  return <span className="hm-ex-tag">{children}</span>;
}

/* ------------------------------------------------------------------ */
/* Urgent sorting: the real rules, in the browser                     */
/* ------------------------------------------------------------------ */
const EXAMPLES = ["no heat since last night", "AC is blowing warm air", "Quote for a new furnace", "Annual tune-up please"];

function UrgentDemo() {
  const [text, setText] = useState(EXAMPLES[0]);
  const service = guessServiceType(text);
  const kw = DEFAULT_SETTINGS.emergencyKeywords.find((k) => text.toLowerCase().includes(k));
  const urgent = Boolean(kw) || service === "no_heat" || service === "no_cool";
  const reason = !text.trim() ? "Type a message" : kw ? `Matched “${kw}”` : urgent ? `${SERVICE_LABEL[service]} is always urgent` : "No urgent words";

  return (
    <div className="hm-urg" data-ui>
      <label htmlFor="urgent-in" className="hm-urg-k">
        A customer&apos;s text <span className="faint">· try your own</span>
      </label>
      <input
        id="urgent-in"
        className="hm-urg-in"
        value={text}
        maxLength={80}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => setText(e.target.value)}
      />
      <div className="hm-urg-ex">
        {EXAMPLES.map((e) => (
          <button key={e} type="button" onClick={() => setText(e)} aria-pressed={e === text} className="hm-urg-b">
            {e}
          </button>
        ))}
      </div>
      <dl className="hm-urg-kv" aria-live="polite">
        <div>
          <dt>Priority</dt>
          <dd>
            <span className={urgent ? "badge badge-hot" : "badge"}>{urgent ? "Urgent" : "Normal"}</span>
            <span className="faint">{reason}</span>
          </dd>
        </div>
        <div>
          <dt>Job</dt>
          <dd>{SERVICE_LABEL[service]}</dd>
        </div>
        <div>
          <dt>Callback target</dt>
          <dd>{urgent ? "10 minutes, any hour" : "15 minutes while you're open"}</dd>
        </div>
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Visuals for the platform panels                                     */
/* ------------------------------------------------------------------ */
function Chip({ children, dot, className = "" }: { children: React.ReactNode; dot?: "blue" | "hot" | "wait" | "ok"; className?: string }) {
  return (
    <span className={`hm-chip ${className}`}>
      {dot ? <i className={`hm-chip-dot hm-d-${dot}`} aria-hidden /> : null}
      {children}
    </span>
  );
}

const ICONS: Record<string, React.ReactNode> = {
  phone: <path d="M5 3h2.5l1.2 3-1.6 1.1a8 8 0 0 0 4.8 4.8L13 10.3l3 1.2V14a1.6 1.6 0 0 1-1.7 1.6A12.5 12.5 0 0 1 3.4 4.7 1.6 1.6 0 0 1 5 3Z" />,
  chat: <path d="M3.5 4.5h12v8h-7l-3.5 3v-3H3.5Z" />,
  form: <path d="M5 2.8h9v13.4H5ZM7.5 6.5h4M7.5 9.5h4M7.5 12.5h2.5" />,
  repeat: <path d="M4 9.5a5.5 5.5 0 0 1 9.6-3.6M15 9.5a5.5 5.5 0 0 1-9.6 3.6M13.8 3.2v2.9h-2.9M5.2 15.8v-2.9h2.9" />,
  chart: <path d="M3.5 15.5h12M5.5 13V9M9.5 13V5.5M13.5 13v-5" />,
  mail: <path d="M2.8 4.8h13.4v9.4H2.8ZM3.2 5.3l6.3 5 6.3-5" />,
  ring: <path d="M6 4h2.2l1 2.6-1.4 1a6.6 6.6 0 0 0 3.6 3.6l1-1.4 2.6 1V13a1.4 1.4 0 0 1-1.5 1.4A9.6 9.6 0 0 1 4.6 5.5 1.4 1.4 0 0 1 6 4ZM12.5 2.5a5 5 0 0 1 4 4M12 5a2.6 2.6 0 0 1 2 2" />,
  alarm: <path d="M9.5 16a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM9.5 7v3.2l2 1.3M3 4.5 5.2 2.6M16 4.5l-2.2-1.9" />,
  clock: <path d="M9.5 16.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM9.5 5.5v4l2.6 1.6" />,
  moon: <path d="M15.5 11.6A6.5 6.5 0 0 1 7.4 3.5a6.5 6.5 0 1 0 8.1 8.1Z" />,
  stop: <path d="M9.5 16.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM4.6 4.6l9.8 9.8" />,
};

export function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 19 19" width="16" height="16" className="hm-icon" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

function Node({ children, icon, className = "" }: { children: React.ReactNode; icon?: string; className?: string }) {
  return (
    <span className={`hm-node ${className}`}>
      {icon ? (
        <i className="hm-node-ic" aria-hidden>
          <Icon name={icon} />
        </i>
      ) : null}
      {children}
    </span>
  );
}

/** Capture, gradient half: the phone rings out, then the text-back. */
function VisRing() {
  const ticks = Array.from({ length: 20 }, (_, i) => i);
  return (
    <div className="hm-vis" role="img" aria-label="Example: the office phone rings, nobody answers, and the caller gets a text.">
      <Chip dot="hot" className="hm-at hm-at-ring1">
        Missed call · (614) 555-0143 · 9:40 PM
      </Chip>
      <svg className="hm-svg" viewBox="0 0 520 120" aria-hidden>
        {ticks.map((i) => (
          <rect key={i} x={20 + i * 24} y={i % 2 ? 46 : 38} width="10" height={i % 2 ? 28 : 44} rx="5" className="hm-tick" style={{ animationDelay: `${i * 70}ms` }} />
        ))}
        <circle cx="500" cy="60" r="7" className="hm-pt" />
        <text x="20" y="112" className="hm-axis">Ringing</text>
        <text x="500" y="112" textAnchor="end" className="hm-axis">No answer</text>
      </svg>
      <div className="hm-bub hm-bub-w hm-at hm-at-ring2" data-ui>
        <i className="hm-from" aria-hidden>NH</i>
        <p>{renderTemplate(T.missed_call_sms, { company: COMPANY, when: "tomorrow at 8:00 AM" })}</p>
      </div>
    </div>
  );
}

/** Capture, grey half: three sources become one lead. */
function VisSources() {
  return (
    <div className="hm-vis hm-vis-tree" role="img" aria-label="Example: a missed call, a text message and a website form all become leads in one list.">
      <div className="hm-row3">
        <Node icon="phone">Missed call</Node>
        <Node icon="chat">Text message</Node>
        <Node icon="form">Website form</Node>
      </div>
      <svg className="hm-links" viewBox="0 0 600 90" preserveAspectRatio="none" aria-hidden>
        <path d="M100 0 C100 50 300 40 300 90" />
        <path d="M300 0 L300 90" />
        <path d="M500 0 C500 50 300 40 300 90" />
      </svg>
      <Node className="hm-node-main">
        <i className="dot dot-live" aria-hidden /> New lead · Dana Whitfield
      </Node>
      <p className="hm-vis-note">One list, reply already sent</p>
    </div>
  );
}

/** Respond, grey half: everyone alerted, one person claims. */
function VisClaim() {
  return (
    <div className="hm-vis hm-vis-tree" role="img" aria-label="Example: a new urgent lead alerts Marco, Priya and Sam. Marco claims it and reminders stop for the others.">
      <Node className="hm-node-main">
        <span className="badge badge-hot">Urgent</span> No heat · (614) 555-0143
      </Node>
      <svg className="hm-links" viewBox="0 0 600 90" preserveAspectRatio="none" aria-hidden>
        <path d="M300 0 C300 50 100 40 100 90" />
        <path d="M300 0 L300 90" />
        <path d="M300 0 C300 50 500 40 500 90" />
      </svg>
      <div className="hm-row3">
        <Node className="hm-node-on">Marco · Claimed</Node>
        <Node className="hm-node-off">Priya · reminders off</Node>
        <Node className="hm-node-off">Sam · reminders off</Node>
      </div>
    </div>
  );
}

/** Follow up, gradient half: the callback clock. */
function VisClock() {
  return (
    <div className="hm-vis" role="img" aria-label="Example: a lead waits. At 15 business minutes the team gets a reminder; 30 minutes later, an escalation.">
      <svg className="hm-svg hm-svg-curve" viewBox="0 0 520 220" aria-hidden>
        <path className="hm-curve" d="M10 200 C 120 196, 170 188, 200 172 S 330 110, 380 70 S 470 18, 510 8" />
        <circle cx="200" cy="172" r="7" className="hm-pt" />
        <circle cx="380" cy="70" r="7" className="hm-pt" />
      </svg>
      <Chip dot="wait" className="hm-at hm-at-c1">
        15 min · reminder to the team
      </Chip>
      <Chip dot="hot" className="hm-at hm-at-c2">
        +30 min · escalation
      </Chip>
    </div>
  );
}

/** Follow up, grey half: quiet hours hold a follow-up until morning. */
function VisQuiet() {
  return (
    <div className="hm-vis hm-vis-tree" role="img" aria-label="Example: a follow-up text falls due at 9:40 PM, waits out quiet hours and goes at 8:00 AM.">
      <Node icon="repeat">Follow-up due · Tue 9:40 PM</Node>
      <svg className="hm-links hm-links-1" viewBox="0 0 600 60" preserveAspectRatio="none" aria-hidden>
        <path d="M300 0 L300 60" />
      </svg>
      <Node className="hm-node-wait">
        <i className="dot dot-wait" aria-hidden /> Quiet hours, 8 PM to 8 AM
      </Node>
      <svg className="hm-links hm-links-1" viewBox="0 0 600 60" preserveAspectRatio="none" aria-hidden>
        <path d="M300 0 L300 60" />
      </svg>
      <Node className="hm-node-main">
        <i className="dot dot-live" aria-hidden /> Sent Wed 8:00 AM
      </Node>
      <p className="hm-vis-note">No Sundays · at most one a day</p>
    </div>
  );
}

/** Measure, gradient half: booked work by week. */
function VisBars() {
  const bars = [38, 52, 46, 70, 62, 88, 104];
  return (
    <div className="hm-vis" role="img" aria-label="Example report: booked jobs rising over seven weeks, with work recovered by follow-up.">
      <Chip dot="ok" className="hm-at hm-at-b1">
        Booked · 23 of 64 <span className="hm-chip-up">36%</span>
      </Chip>
      <svg className="hm-svg hm-svg-bars" viewBox="0 0 520 200" aria-hidden>
        {bars.map((h, i) => (
          <rect key={i} x={30 + i * 68} y={190 - h} width="46" height={h} rx="8" className="hm-bar" style={{ animationDelay: `${i * 60}ms` }} />
        ))}
        <path className="hm-curve" d={`M53 ${190 - bars[0] - 16} ` + bars.map((h, i) => `L${53 + i * 68} ${190 - h - 16}`).join(" ")} />
        <circle cx={53 + 6 * 68} cy={190 - bars[6] - 16} r="7" className="hm-pt" />
      </svg>
      <Chip className="hm-at hm-at-b2">Recovered by follow-up · $9,420</Chip>
    </div>
  );
}

/** Measure, grey half: where enquiries came from. */
function VisSourcesReport() {
  return (
    <div className="hm-vis hm-vis-tree" role="img" aria-label="Example report: 64 enquiries, 29 from missed calls, 21 from the website form and 14 from texts.">
      <Node icon="chart">64 enquiries · last 30 days</Node>
      <svg className="hm-links" viewBox="0 0 600 90" preserveAspectRatio="none" aria-hidden>
        <path d="M300 0 C300 50 100 40 100 90" />
        <path d="M300 0 L300 90" />
        <path d="M300 0 C300 50 500 40 500 90" />
      </svg>
      <div className="hm-row3">
        <Node>Missed calls · 29</Node>
        <Node>Website form · 21</Node>
        <Node>Texts · 14</Node>
      </div>
      <p className="hm-vis-note">Booked rate per source · reasons for lost jobs</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Platform: pill tabs switching split panels                          */
/* ------------------------------------------------------------------ */
type Pillar = {
  id: string;
  name: string;
  tone: "peach" | "lilac" | "blue" | "rose";
  a: [string, string];
  b: [string, string];
  c: [string, string];
  VisA: () => React.ReactNode;
  VisB: () => React.ReactNode;
  live?: boolean;
};

const PILLARS: Pillar[] = [
  {
    id: "capture",
    name: "Capture",
    tone: "peach",
    a: ["Missed-call text-back", "Your phone rings as it does today. If nobody answers, the call comes to us and the caller gets a text from your business name within seconds."],
    b: ["Calls, texts and web forms", "Inbound texts, a hosted enquiry page and your own website form all land as leads in one list."],
    c: ["No duplicates", "A second call or form from the same number or email within 30 days joins the open lead."],
    VisA: VisRing,
    VisB: VisSources,
  },
  {
    id: "respond",
    name: "Respond",
    tone: "lilac",
    a: ["Urgent sorting", "Texts and forms are read when the lead comes in. No heat, no cooling, a gas smell or a CO alarm gets a 10-minute callback target at any hour."],
    b: ["Team alerts and Claim", "Everyone you invite is alerted. One tap on Claim takes the lead and stops reminders for the rest."],
    c: ["The right first reply", "Text or email, worded for open hours, closed hours or an urgent job. Every template is yours to edit."],
    VisA: UrgentDemo,
    VisB: VisClaim,
    live: true,
  },
  {
    id: "follow-up",
    name: "Follow up",
    tone: "blue",
    a: ["Callback clock", "15 open minutes by default. A reminder when the target passes, an escalation 30 minutes later."],
    b: ["Follow-ups with manners", "Nothing automatic between 8 PM and 8 AM or on Sundays, and at most one text a day. Cancelled the moment your team calls or texts."],
    c: ["Next-day and quote follow-ups", "One polite text 24 hours later if nobody has reached them, only with consent. Quote follow-ups at 24 hours, 3 days and 7 days, if you switch them on."],
    VisA: VisClock,
    VisB: VisQuiet,
  },
  {
    id: "measure",
    name: "Measure",
    tone: "rose",
    a: ["Booked and recovered", "Mark a job booked with its value. Reports shows the work recovered by follow-up."],
    b: ["Sources and losses", "Enquiries by source with booked rate, and the reasons jobs were lost."],
    c: ["Speed to a person", "Median time to the first reply and to the first real conversation, for 7, 30 or 90 days."],
    VisA: VisBars,
    VisB: VisSourcesReport,
  },
];

export function Platform() {
  const [active, setActive] = useState(0);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const p = PILLARS[active];

  function onKey(e: React.KeyboardEvent) {
    let n = active;
    if (e.key === "ArrowRight") n = (active + 1) % PILLARS.length;
    else if (e.key === "ArrowLeft") n = (active - 1 + PILLARS.length) % PILLARS.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = PILLARS.length - 1;
    else return;
    e.preventDefault();
    setActive(n);
    refs.current[n]?.focus();
  }

  return (
    <div className="hm-plat">
      <div className="hm-tabs-row">
        <div className="hm-tabs" role="tablist" aria-label="What ENQOR does" onKeyDown={onKey}>
          {PILLARS.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`pl-tab-${t.id}`}
              aria-selected={i === active}
              aria-controls="pl-panel"
              tabIndex={i === active ? 0 : -1}
              className="hm-tab"
              onClick={() => setActive(i)}
            >
              {t.name}
            </button>
          ))}
        </div>
      </div>
      <div id="pl-panel" role="tabpanel" aria-labelledby={`pl-tab-${p.id}`} className="hm-panel-wrap" key={p.id}>
        <div className="hm-split">
          <div className={`hm-half hm-fill hm-fill-${p.tone}`}>
            <i className="hm-dots hm-dots-tr" aria-hidden />
            <div className="hm-half-vis">
              <p.VisA />
            </div>
            <div className="hm-half-cap">
              <h3 className="hm-h3">
                {p.a[0]} {p.live ? <span className="hm-live-tag">Live, the real rules</span> : <Ex />}
              </h3>
              <p className="muted">{p.a[1]}</p>
            </div>
          </div>
          <div className="hm-half hm-grey">
            <i className="hm-dots hm-dots-tl" aria-hidden />
            <div className="hm-half-vis">
              <p.VisB />
            </div>
            <div className="hm-half-cap">
              <h3 className="hm-h3">
                {p.b[0]} <Ex />
              </h3>
              <p className="muted">{p.b[1]}</p>
            </div>
          </div>
        </div>
        <div className="hm-third">
          <h3 className="hm-h3">{p.c[0]}</h3>
          <p className="muted">{p.c[1]}</p>
          <Link href={`/features#${p.id}`} className="hm-tlink arrow">
            More on {p.name.toLowerCase()}
          </Link>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Use cases: a transcript band and the row of cases under it          */
/* ------------------------------------------------------------------ */
type Line = { who: "in" | "out" | "sys"; text: string; t: string };
type Case = { id: string; href: string; blob: string; title: string; short: string; head: string; body: string; when: string; lines: Line[] };

const CASES: Case[] = [
  {
    id: "night",
    href: "/features#capture",
    blob: "rose",
    title: "The 9 PM no-heat call",
    short: "The office is dark and a furnace just quit. They hear from you before they try the next number.",
    head: "No heat at 9 PM, answered in seconds",
    body: "The caller gets a text from your business name at once. Their reply lands in your on-call tech's texts, not in tomorrow's voicemail.",
    when: "Tue · 9:04 PM",
    lines: [
      { who: "sys", t: "9:04 PM", text: "Missed call · nobody picked up" },
      { who: "out", t: "9:04 PM", text: renderTemplate(T.missed_call_sms, { company: COMPANY, when: "tomorrow at 8:00 AM" }) },
      { who: "in", t: "9:05 PM", text: "Furnace quit, no heat and two kids in the house. Can someone come tonight?" },
      { who: "sys", t: "9:05 PM", text: "Reply forwarded to your team · automation paused" },
      { who: "sys", t: "9:11 PM", text: "Marco called back · call logged" },
    ],
  },
  {
    id: "saturday",
    href: "/features#capture",
    blob: "peach",
    title: "The Saturday quote",
    short: "You closed at 1 PM. They're calling three companies this weekend, and you answer first.",
    head: "A Saturday quote, first on Monday's list",
    body: "They hear from you first, with a promise you can keep. The callback clock starts counting when you open.",
    when: "Sat · 3:40 PM",
    lines: [
      { who: "sys", t: "3:40 PM", text: "Missed call · closed since 1:00 PM" },
      { who: "out", t: "3:40 PM", text: renderTemplate(T.missed_call_sms, { company: COMPANY, when: "Monday at 8:00 AM" }) },
      { who: "in", t: "3:43 PM", text: "Looking for a quote to replace a 20-year-old furnace. Monday is fine." },
      { who: "sys", t: "3:43 PM", text: "Reply forwarded to your team" },
      { who: "sys", t: "Mon 8:00 AM", text: "Callback clock starts · 15 business minutes" },
    ],
  },
  {
    id: "rush",
    href: "/features#follow-up",
    blob: "blue",
    title: "The tune-up rush",
    short: "Every tech is on a roof. Each form still gets a reply, and the clock nags the team, not you.",
    head: "The tune-up rush, with nobody left waiting",
    body: "Each request gets a reply. Reminders go to the team when the target passes, and anyone still unreached gets one polite text the next day.",
    when: "Mon · 10:02 AM",
    lines: [
      { who: "sys", t: "10:02 AM", text: "Website form · SMS consent stored" },
      { who: "out", t: "10:02 AM", text: renderTemplate(T.ack_sms_open, { first_name: "Priya", company: COMPANY }) },
      { who: "sys", t: "10:17 AM", text: "Not contacted yet (15 min) · reminder sent" },
      { who: "out", t: "Tue 10:02 AM", text: renderTemplate(T.followup_1_sms, { first_name: "Priya", company: COMPANY }) },
      { who: "in", t: "Tue 10:09 AM", text: "Yes please, Thursday morning works." },
    ],
  },
  {
    id: "stop",
    href: "/trust#consent",
    blob: "green",
    title: "When they say stop",
    short: "Plain words count. They're opted out at once, get one confirmation, and hear nothing more.",
    head: "“Stop,” heard the first time",
    body: "“Don't text me” works as well as STOP. Pending follow-ups are cancelled at once and they get one confirmation, then silence.",
    when: "Thu · 2:15 PM",
    lines: [
      { who: "out", t: "2:15 PM", text: renderTemplate(T.followup_1_sms, { first_name: "Jordan", company: COMPANY }) },
      { who: "in", t: "2:20 PM", text: "Already found someone, please don't text me again" },
      { who: "sys", t: "2:20 PM", text: "Opted out · pending follow-ups cancelled" },
      { who: "out", t: "2:20 PM", text: `You've been unsubscribed from ${COMPANY} texts. No more messages will be sent.` },
    ],
  },
];

export function Cases() {
  const [active, setActive] = useState(0);
  const c = CASES[active];
  return (
    <div className="hm-cases">
      <div className="hm-case-band">
        <div className="hm-case-haze" aria-hidden />
        <i className="hm-dots hm-dots-case" aria-hidden />
        <div className="hm-case-copy" key={`c-${c.id}`}>
          <h3 className="hm-case-h">{c.head}</h3>
          <p>{c.body}</p>
          <Link href={c.href} className="sq-btn sq-btn-ink arrow">
            How it works
          </Link>
        </div>
        <div className="hm-tx" data-ui key={`t-${c.id}`} aria-label={`Example lead history: ${c.title}`} role="group">
          <p className="hm-tx-head">
            <span>{c.when}</span>
            <Ex>Example lead history</Ex>
          </p>
          <ol>
            {c.lines.map((l, i) => (
              <li key={i} className={`hm-tx-${l.who}`} style={{ "--i": i } as React.CSSProperties}>
                {l.who === "sys" ? (
                  <p className="hm-tx-sysp">
                    {l.text} <span className="faint">· {l.t}</span>
                  </p>
                ) : l.who === "out" ? (
                  <div className="hm-bub hm-bub-w">
                    <i className="hm-from" aria-hidden>NH</i>
                    <p>{l.text}</p>
                  </div>
                ) : (
                  <p className="hm-bub hm-bub-d">{l.text}</p>
                )}
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="hm-uses" role="tablist" aria-label="Choose a use case">
        {CASES.map((u, i) => (
          <button
            key={u.id}
            type="button"
            role="tab"
            aria-selected={i === active}
            className="hm-use"
            onClick={() => setActive(i)}
          >
            <UseIcon kind={u.id} />
            <span className="hm-use-t">{u.title}</span>
            <span className="hm-use-s">{u.short}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Small drawings that show what happens in each use case (not decoration). */
function UseIcon({ kind }: { kind: string }) {
  const common = { width: 88, height: 56, viewBox: "0 0 88 56", fill: "none", className: "hm-use-ic", "aria-hidden": true } as const;
  if (kind.includes("heat") || kind.includes("9pm") || kind === "night") {
    // A house at night, temperature falling, an urgent dot.
    return (
      <svg {...common}>
        <path d="M58 10a8 8 0 1 0 8 11 6.5 6.5 0 0 1-8-11Z" className="hm-ic-soft" />
        <path d="M10 30 30 14l20 16v20H10Z" className="hm-ic-line" />
        <rect x="24" y="36" width="12" height="14" rx="2" className="hm-ic-line" />
        <rect x="64" y="22" width="8" height="26" rx="4" className="hm-ic-line" />
        <circle cx="68" cy="44" r="5" className="hm-ic-hot" />
        <path d="M68 41V30" className="hm-ic-hotline" />
        <path d="M78 26v12m-3-3 3 3 3-3" className="hm-ic-line" />
      </svg>
    );
  }
  if (kind.includes("sat") || kind.includes("quote")) {
    // A closed Saturday on the calendar, a quote request with a price.
    return (
      <svg {...common}>
        <rect x="6" y="10" width="36" height="38" rx="5" className="hm-ic-line" />
        <path d="M6 20h36M15 6v8M33 6v8" className="hm-ic-line" />
        <text x="24" y="38" textAnchor="middle" className="hm-ic-t">SAT</text>
        <rect x="50" y="14" width="32" height="38" rx="5" className="hm-ic-fill" />
        <path d="M56 24h20M56 31h14" className="hm-ic-line" />
        <text x="66" y="46" textAnchor="middle" className="hm-ic-t hm-ic-acc">$</text>
      </svg>
    );
  }
  if (kind.includes("tune") || kind.includes("rush")) {
    // Several form requests stacking up, each one already answered.
    return (
      <svg {...common}>
        <rect x="18" y="6" width="34" height="24" rx="5" className="hm-ic-soft" />
        <rect x="12" y="14" width="34" height="24" rx="5" className="hm-ic-fill" />
        <rect x="6" y="22" width="34" height="26" rx="5" className="hm-ic-line hm-ic-white" />
        <path d="M12 31h20M12 38h14" className="hm-ic-line" />
        <circle cx="68" cy="30" r="14" className="hm-ic-line" />
        <path d="M68 22v8l5 4" className="hm-ic-acc-line" />
      </svg>
    );
  }
  // STOP: the customer's text, then notifications switched off.
  return (
    <svg {...common}>
      <rect x="6" y="12" width="40" height="22" rx="11" className="hm-ic-dark" />
      <text x="26" y="27" textAnchor="middle" className="hm-ic-t hm-ic-inv">STOP</text>
      <path d="M62 20a9 9 0 0 1 18 0v8l3 5H59l3-5Z" className="hm-ic-line" />
      <path d="M67 37a4 4 0 0 0 8 0" className="hm-ic-line" />
      <path d="M58 46 84 14" className="hm-ic-acc-line" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Missed-call calculator (visitor's own numbers)                      */
/* ------------------------------------------------------------------ */
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export function Calculator() {
  const uid = useId();
  const [calls, setCalls] = useState<number>(CALC_DEFAULTS.callsPerWeek);
  const [value, setValue] = useState<number>(CALC_DEFAULTS.jobValue);
  const [share, setShare] = useState<number>(CALC_DEFAULTS.sharePct);
  const clamp = (n: number, lo: number, hi: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo);

  const perWeek = calls * (share / 100) * value;
  const yearly = perWeek * 52;
  const monthly = yearly / 12;
  const lostJobs = Math.round(calls * (share / 100) * 52);

  return (
    <div className="hm-split hm-calc">
      <form className="hm-half hm-calc-in" onSubmit={(e) => e.preventDefault()} aria-label="Your numbers">
        <div className="hm-field">
          <div className="hm-field-top">
            <label htmlFor={`${uid}-calls`}>Missed calls per week</label>
            <input
              type="number"
              className="hm-num num"
              min={0}
              max={200}
              value={calls}
              aria-label="Missed calls per week, number"
              onChange={(e) => setCalls(clamp(e.target.valueAsNumber, 0, 200))}
            />
          </div>
          <input id={`${uid}-calls`} type="range" min={0} max={60} value={Math.min(calls, 60)} onChange={(e) => setCalls(Number(e.target.value))} className="hm-range" />
        </div>
        <div className="hm-field">
          <div className="hm-field-top">
            <label htmlFor={`${uid}-val`}>Average job value</label>
            <span className="hm-money">
              <span aria-hidden>$</span>
              <input
                id={`${uid}-val`}
                type="number"
                className="hm-num num"
                min={0}
                max={50000}
                step={10}
                value={value}
                onChange={(e) => setValue(clamp(e.target.valueAsNumber, 0, 50000))}
              />
            </span>
          </div>
          <div className="seg hm-seg" role="group" aria-label="Common job values">
            {[150, 400, 900, 6000].map((v) => (
              <button key={v} type="button" aria-pressed={value === v} onClick={() => setValue(v)}>
                {money(v)}
              </button>
            ))}
          </div>
        </div>
        <div className="hm-field">
          <div className="hm-field-top">
            <label htmlFor={`${uid}-share`}>Share who call the next company</label>
            <output htmlFor={`${uid}-share`} className="num hm-out-v">
              {share}%
            </output>
          </div>
          <input id={`${uid}-share`} type="range" min={0} max={100} step={5} value={share} onChange={(e) => setShare(Number(e.target.value))} className="hm-range" />
        </div>
        <p className="small faint">Defaults are placeholders. Use your own call log for a real picture.</p>
      </form>
      <div className="hm-half hm-fill hm-fill-peach hm-calc-out" aria-live="polite">
        <i className="hm-dots hm-dots-tr" aria-hidden />
        <div className="hm-calc-card">
          <p className="hm-calc-k">
            Work at risk per month <Ex>Estimate</Ex>
          </p>
          <p className="hm-calc-big num">{money(monthly)}</p>
          <div className="hm-calc-row">
            <div>
              <p className="small muted">Per year</p>
              <p className="hm-calc-mid num">{money(yearly)}</p>
            </div>
            <div>
              <p className="small muted">Jobs per year</p>
              <p className="hm-calc-mid num">{lostJobs.toLocaleString("en-US")}</p>
            </div>
          </div>
          <p className="small muted">
            {calls} calls × {share}% × {money(value)} × 52 weeks. An estimate, not a result: ENQOR can&apos;t promise every caller books.
          </p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Get started: the request goes to a person                           */
/* ------------------------------------------------------------------ */
export function StartForm() {
  const [state, action, busy] = useActionState(requestCallAction, {});
  // The plan picked on /pricing comes in the address.
  const [pick, setPick] = useState<{ plan: Plan; yearly: boolean } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const plan = planOf(q.get("plan"));
    if (plan) setPick({ plan, yearly: q.get("billing") === "yearly" });
  }, []);
  if (state.ok) {
    return (
      <div className="hm-done" role="status">
        <p className="hm-h3">Thanks, we have it</p>
        <p>A person will email you to answer your questions and set up a short call. Nothing starts and nothing is charged before you say so.</p>
      </div>
    );
  }
  return (
    <form
      className="hm-start"
      onSubmit={(e) => {
        // Sent by hand so a refused form keeps what was typed.
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      {pick ? (
        <p className="hm-start-wide">
          <input type="hidden" name="plan" value={pick.plan.id} />
          <input type="hidden" name="billing" value={pick.yearly ? "yearly" : "monthly"} />
          Your plan: <b>{pick.plan.name}</b>, {pick.yearly ? `${usd(yearlyTotal(pick.plan))} a year` : `${usd(pick.plan.monthly)} a month`}.{" "}
          <Link href="/pricing" className="text-link" style={{ textDecorationColor: "currentColor" }}>
            Change plan
          </Link>
        </p>
      ) : null}
      <div>
        <label htmlFor="st-name">Your name</label>
        <input id="st-name" name="name" required maxLength={80} autoComplete="name" className="hm-signup-in" />
      </div>
      <div>
        <label htmlFor="st-company">Company</label>
        <input id="st-company" name="company" required maxLength={120} autoComplete="organization" className="hm-signup-in" />
      </div>
      <div>
        <label htmlFor="st-email">Work email</label>
        <input id="st-email" name="email" type="email" required maxLength={200} autoComplete="email" className="hm-signup-in" />
      </div>
      <div>
        <label htmlFor="st-phone">Phone</label>
        <input id="st-phone" name="phone" type="tel" required maxLength={40} autoComplete="tel" className="hm-signup-in" />
      </div>
      <div className="hm-start-wide">
        <label htmlFor="st-note">Anything we should know? (optional)</label>
        <input id="st-note" name="note" maxLength={500} autoComplete="off" className="hm-signup-in" />
      </div>
      <div className="sr-only" aria-hidden>
        <label htmlFor="st-url">Leave this empty</label>
        <input id="st-url" name="website_url" tabIndex={-1} autoComplete="off" />
      </div>
      <button type="submit" className="sq-btn sq-btn-dark sq-btn-lg hm-start-wide" disabled={busy}>
        {busy ? "Sending…" : "Get started"}
      </button>
      {state.problem ? (
        <p role="alert" className="hm-err hm-start-wide">
          {state.problem}
        </p>
      ) : null}
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Floating pill dock                                                  */
/* ------------------------------------------------------------------ */
/**
 * Shows once the hero's buttons have scrolled away. Hides while the sign-up
 * band or the footer is on screen, and on phones and tablets while scrolling down, so it
 * never sits over what someone is reading.
 */
export function Dock() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const hero = document.getElementById("hm-hero-cta");
    const start = document.getElementById("start");
    const foot = document.querySelector("footer");
    const seen = new Map<Element, boolean>();
    let lastY = window.scrollY;
    let goingDown = false;
    const phone = window.matchMedia("(max-width: 1040px)");

    const update = () => {
      const heroOn = hero ? seen.get(hero) ?? true : false;
      const startOn = start ? seen.get(start) ?? false : false;
      const footOn = foot ? seen.get(foot) ?? false : false;
      setShow(!heroOn && !startOn && !footOn && !(phone.matches && goingDown));
    };
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target, e.isIntersecting);
        update();
      },
      { rootMargin: "0px 0px -40px 0px" },
    );
    [hero, start, foot].forEach((el) => el && io.observe(el));
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - lastY) > 6) {
        goingDown = y > lastY;
        lastY = y;
        update();
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <div className="hm-dock" data-show={show} aria-hidden={!show}>
      <a href="#start" className="hm-dock-a" tabIndex={show ? 0 : -1}>
        <span className="hm-dock-t">
          <b>Get started with ENQOR</b>
          <span>We do the setup for you</span>
        </span>
        <span className="hm-dock-arrow" aria-hidden>→</span>
      </a>
    </div>
  );
}
