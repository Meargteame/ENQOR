"use client";
import { useId, useState } from "react";
import { CALC_DEFAULTS, OFFER, usd } from "@/lib/offer";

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

/** Set against the one plan. The first numbers are on the low side. */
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
            <p className="faint">ENQOR, one location</p>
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
