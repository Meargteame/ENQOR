"use client";
import Link from "next/link";
import { useId, useState } from "react";

export type Plan = {
  id: string;
  name: string;
  forWhom: string;
  monthly: number;
  unit: string;
  note: string;
  main?: boolean;
  features: string[];
};

export type Pricing = {
  plans: Plan[];
};

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export function Plans({ pricing }: { pricing: Pricing }) {
  return (
    <div className="pc-plans">
      <div className="pc-cards">
        {pricing.plans.map((p, i) => (
          <article
            key={p.id}
            className={`pc-plan${p.main ? " pc-plan-rec" : ""}`}
            data-reveal
            style={{ "--d": `${200 + i * 80}ms` } as React.CSSProperties}
            aria-labelledby={`plan-${p.id}`}
          >
            <header className="pc-plan-head">
              <div className="pc-plan-name">
                <h3 id={`plan-${p.id}`} className="h-sm">
                  {p.name}
                </h3>
              </div>
              <p className="muted">{p.forWhom}</p>
            </header>
            <div className="pc-price">
              <p>
                <span className="pc-amt num">{usd(p.monthly)}</span>
                <span className="pc-unit">{p.unit}</span>
              </p>
              <p className="small faint">{p.note}</p>
            </div>
            {p.main ? (
              <Link href="/login" className="sq-btn sq-btn-lg arrow pc-cta sq-btn-dark">
                Get started
              </Link>
            ) : null}
            <ul className="pc-feats">
              {p.features.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <p className="small faint pc-note" data-reveal style={{ "--d": "420ms" } as React.CSSProperties}>
        Texts and calls go through your own Twilio account and are billed by Twilio at cost. Prices in US dollars.
      </p>
      <p className="muted pc-note" data-reveal style={{ "--d": "460ms" } as React.CSSProperties}>
        If at least 10 calls from mobiles are missed in your first 30 days of texting and none of those callers replies, we refund your first month.{" "}
        <Link href="/refunds" className="text-link pc-ul">
          Refunds and cancellation
        </Link>
      </p>
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format: (v: number) => string;
}) {
  const id = useId();
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="pc-field">
      <div className="pc-field-top">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id} className="num">
          {format(value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        className="pc-range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--p": `${pct}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="pc-field-ends small num" aria-hidden>
        <span>{format(min)}</span>
        <span>{format(max)}</span>
      </div>
    </div>
  );
}

export function Calculator({ pricing }: { pricing: Pricing }) {
  const [calls, setCalls] = useState(10);
  const [job, setJob] = useState(400);
  const [lost, setLost] = useState(30);
  const plan = pricing.plans[0];

  const callsMonth = (calls * 52) / 12;
  const jobsLost = callsMonth * (lost / 100);
  const atRisk = jobsLost * job;
  const breakEven = Math.max(1, Math.ceil(plan.monthly / job));
  const ratio = atRisk > 0 ? Math.min(100, (plan.monthly / atRisk) * 100) : 100;

  return (
    <div className="pc-calc">
      <div className="pc-calc-in">
        <Slider
          label="Missed calls a week"
          value={calls}
          min={1}
          max={60}
          step={1}
          onChange={setCalls}
          format={(v) => String(v)}
        />
        <Slider
          label="Average job value"
          value={job}
          min={100}
          max={5000}
          step={50}
          onChange={setJob}
          format={(v) => usd(v)}
        />
        <Slider
          label="Callers who ring someone else"
          value={lost}
          min={5}
          max={80}
          step={5}
          onChange={setLost}
          format={(v) => `${v}%`}
        />
      </div>

      <div className="pc-calc-out" aria-live="polite">
        <div className="pc-out-row">
          <p className="faint">Revenue at risk each month</p>
          <p className="pc-out-big num">{usd(atRisk)}</p>
          <p className="small faint num">
            About {jobsLost < 10 ? jobsLost.toFixed(1) : Math.round(jobsLost)} jobs from {Math.round(callsMonth)} missed calls a month
          </p>
        </div>
        <div className="pc-vs" aria-hidden>
          <span style={{ width: `${ratio}%` }} />
        </div>
        <div className="pc-out-row pc-out-split">
          <div>
            <p className="faint">ENQOR, one location</p>
            <p className="pc-out-mid num">
              {usd(plan.monthly)}
              <span className="faint">{plan.unit}</span>
            </p>
          </div>
          <div>
            <p className="faint">Pays for itself after</p>
            <p className="pc-out-mid num">
              {breakEven} saved {breakEven === 1 ? "job" : "jobs"}
              <span className="faint"> a month</span>
            </p>
          </div>
        </div>
        <p className="small faint">Estimate from your numbers. Uses 52 weeks a year and the monthly price.</p>
      </div>
    </div>
  );
}
