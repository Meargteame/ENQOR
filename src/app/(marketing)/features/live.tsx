"use client";
import { useEffect, useState } from "react";

const PILLARS = [
  { id: "capture", label: "Capture" },
  { id: "respond", label: "Respond" },
  { id: "follow-up", label: "Follow up" },
  { id: "measure", label: "Measure" },
];

/** Launchese-style segmented control that jumps to (and tracks) the four chapters. */
export function PillarNav() {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const els = PILLARS.map((p) => document.getElementById(p.id)).filter(Boolean) as HTMLElement[];
    if (!("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div className="seg ft-seg" role="group" aria-label="Jump to a part of the product">
      {PILLARS.map((p, i) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={active === p.id}
          onClick={() => {
            document.getElementById(p.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
            history.replaceState(null, "", `#${p.id}`);
          }}
        >
          <span className="ft-seg-i">0{i + 1}</span>
          {p.label}
        </button>
      ))}
    </div>
  );
}

const ACKS = {
  open: {
    label: "Open",
    when: "Tue 10:15 AM",
    text: "Hi Dana, thanks for contacting Northside Heating & Air. We've got your request and someone will call you shortly. Reply STOP to opt out.",
    note: "Callback target: 15 open minutes",
  },
  closed: {
    label: "Closed",
    when: "Sat 3:40 PM",
    text: "Hi Dana, thanks for contacting Northside Heating & Air. We're closed right now but will call you Monday at 8:00 AM. Reply STOP to opt out.",
    note: "Clock starts when you open",
  },
  urgent: {
    label: "Urgent",
    when: "Tue 9:40 PM",
    text: "Hi Dana, Northside Heating & Air here. We've flagged your request as urgent and our on-call team has been alerted. If you smell gas or a carbon monoxide alarm is going off, leave the home now and call 911 or your gas utility. Reply STOP to opt out.",
    note: "Callback target: 10 real minutes, any hour",
  },
} as const;
type AckKey = keyof typeof ACKS;

/** Acknowledgement preview: the reply changes with open / closed / urgent. */
export function AckSwitch() {
  const [k, setK] = useState<AckKey>("urgent");
  const a = ACKS[k];
  return (
    <div className="frag ft-ack" data-ui>
      <div className="ft-frag-top">
        <p className="frag-k">Acknowledgement · picked automatically</p>
        <div className="seg ft-seg-sm" role="group" aria-label="Situation">
          {(Object.keys(ACKS) as AckKey[]).map((key) => (
            <button key={key} type="button" aria-pressed={k === key} onClick={() => setK(key)}>
              {ACKS[key].label}
            </button>
          ))}
        </div>
      </div>
      <p className="sms sms-out ft-ack-sms" aria-live="polite">
        {a.text}
      </p>
      <div className="ft-ack-foot">
        <span className="mono faint">{a.when}</span>
        <span className={k === "urgent" ? "badge badge-hot" : "badge"}>{a.note}</span>
      </div>
    </div>
  );
}

const RANGES = {
  "7": { enq: 17, booked: 6, value: "11,200", rec: "1,450", reply: "0:38", person: "6 min", missed: [7, 6], src: [7, 5, 4, 1], rate: [43, 40, 25, 0] },
  "30": { enq: 64, booked: 23, value: "41,800", rec: "6,250", reply: "0:41", person: "9 min", missed: [26, 22], src: [26, 17, 15, 6], rate: [42, 35, 27, 33] },
  "90": { enq: 181, booked: 62, value: "118,400", rec: "17,900", reply: "0:44", person: "11 min", missed: [71, 60], src: [71, 49, 44, 17], rate: [39, 34, 30, 29] },
} as const;
type RangeKey = keyof typeof RANGES;
const SOURCES = ["Missed call", "Text", "Website form", "Manual"];

/** Example report with a working 7 / 30 / 90-day switch. */
export function ReportFrag() {
  const [r, setR] = useState<RangeKey>("30");
  const d = RANGES[r];
  const max = Math.max(...d.src);
  return (
    <div className="frag ft-report" data-ui>
      <div className="ft-frag-top">
        <p className="frag-k">
          Reports · <span className="badge">Example data</span>
        </p>
        <div className="seg ft-seg-sm" role="group" aria-label="Range">
          {(Object.keys(RANGES) as RangeKey[]).map((key) => (
            <button key={key} type="button" aria-pressed={r === key} onClick={() => setR(key)}>
              {key} days
            </button>
          ))}
        </div>
      </div>

      <dl className="ft-kpis">
        <div>
          <dt>Enquiries</dt>
          <dd className="num">{d.enq}</dd>
        </div>
        <div>
          <dt>Booked</dt>
          <dd className="num">
            {d.booked} <small>${d.value}</small>
          </dd>
        </div>
        <div className="ft-kpi-hi">
          <dt>Recovered by follow-up</dt>
          <dd className="num">${d.rec}</dd>
        </div>
        <div>
          <dt>Median first reply</dt>
          <dd className="num">{d.reply}</dd>
        </div>
      </dl>

      <div className="ft-chart">
        <p className="frag-k">Enquiries by source · booked rate</p>
        <svg viewBox="0 -14 400 164" role="img" aria-label={`Enquiries by source over ${r} days, example data`}>
          {d.src.map((v, i) => {
            const h = Math.max(4, (v / max) * 104);
            const x = 14 + i * 98;
            return (
              <g key={SOURCES[i]}>
                <rect x={x} y={118 - h} width="58" height={h} fill={i === 0 ? "#1450e6" : "#e3ded3"} />
                <text x={x} y={112 - h} fontSize="12" fill="#000" className="ft-svg-num">
                  {v}
                </text>
                <text x={x + 64} y={116} fontSize="11" fill="#6b7079">
                  {d.rate[i]}%
                </text>
                <text x={x} y={138} fontSize="11.5" fill="#4b5058">
                  {SOURCES[i]}
                </text>
              </g>
            );
          })}
          <line x1="0" x2="400" y1="118.5" y2="118.5" stroke="#000" strokeWidth="1" />
        </svg>
      </div>

      <div className="ft-report-foot">
        <div>
          <p className="frag-k">Missed calls</p>
          <p className="num">
            <b>{d.missed[0]}</b> <span className="faint">· {d.missed[1]} called back or replied</span>
          </p>
        </div>
        <div>
          <p className="frag-k">Median time to first person</p>
          <p className="num">
            <b>{d.person}</b>
          </p>
        </div>
      </div>
    </div>
  );
}
