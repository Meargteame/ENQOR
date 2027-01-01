"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { CALC_DEFAULTS, OFFER, PLANS, usd, yearlyPerMonth, yearlyTotal } from "@/lib/offer";

function Tick() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m4 9.6 3.4 3.3L14 5.8" />
    </svg>
  );
}

/**
 * The three plans, with the price by month or by year. Each button takes the choice to the request form.
 * `compact` (the home page): monthly prices and the limits only, with a link to /pricing for the rest.
 */
export function Plans({ compact = false }: { compact?: boolean } = {}) {
  const [yearly, setYearly] = useState(false);
  return (
    <>
      {compact ? null : (
      <div className="pc-switch">
        <div className="seg pc-seg" role="group" aria-label="How you pay">
          <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>
            Monthly
          </button>
          <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>
            Yearly
          </button>
        </div>
        <p className="muted">Two months free when you pay for a year</p>
      </div>
      )}
      <div className={compact ? "pc-plans pc-plans-compact" : "pc-plans"}>
        {PLANS.map((p) => {
          const main = p.id === "growth";
          return (
            <section key={p.id} className={`pc-plan pc-plan-${p.id}${main ? " pc-plan-main" : ""}`} aria-labelledby={`plan-${p.id}`}>
              <div className="pc-card">
                <div className="pc-card-dots" aria-hidden />
                <div className="pc-card-top">
                  <h2 id={`plan-${p.id}`} className="pc-name">
                    {p.name}
                  </h2>
                  <p className="pc-price" aria-live="polite">
                    <span className="pc-amt num">{usd(yearly ? yearlyPerMonth(p) : p.monthly)}</span>
                    <span className="pc-unit">a month</span>
                  </p>
                </div>
                <p className="pc-for">{p.forWhom}</p>
                <Link href={`/get-started?plan=${p.id}${yearly ? "&billing=yearly" : ""}`} className="sq-btn sq-btn-lg pc-go sq-btn-light" aria-label={`Get started with ${p.name}`}>
                  Get started
                </Link>
                <p className="pc-bill num">{yearly ? `${usd(yearlyTotal(p))} paid once a year` : "Paid monthly, no contract"}</p>
              </div>
              <div className="pc-feats">
                <dl className="pc-limits">
                  <div>
                    <dt>Missed calls</dt>
                    <dd>Up to {p.calls} a month</dd>
                  </div>
                  <div>
                    <dt>Team</dt>
                    <dd>{p.team}</dd>
                  </div>
                </dl>
                {compact ? null : (
                <>
                <h3 className="pc-adds">{p.adds ?? "What you get"}</h3>
                <ul>
                  {p.features.map(([t, detail]) => (
                    <li key={t}>
                      <Tick />
                      <span>
                        <b>{t}</b>
                        <span>{detail}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                </>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </>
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

/** Set against the Growth plan. The first numbers are on the low side. */
export function Calculator() {
  const [calls, setCalls] = useState<number>(CALC_DEFAULTS.callsPerWeek);
  const [job, setJob] = useState<number>(CALC_DEFAULTS.jobValue);
  const [lost, setLost] = useState<number>(CALC_DEFAULTS.sharePct);

  const callsMonth = (calls * 52) / 12;
  const jobsLost = callsMonth * (lost / 100);
  const atRisk = jobsLost * job;
  const breakEven = Math.max(1, Math.ceil(OFFER.monthly / job));
  const ratio = atRisk > 0 ? Math.min(100, (OFFER.monthly / atRisk) * 100) : 100;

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
            <p className="faint">ENQOR Growth, one location</p>
            <p className="pc-out-mid num">
              {usd(OFFER.monthly)}
              <span className="faint"> a month</span>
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
        <p className="small faint">Estimate from your numbers. It uses 52 weeks a year.</p>
      </div>
    </div>
  );
}
