"use client";
import { useState } from "react";
import { MAX_BODY, MONTHS, PER_DAY, STARTERS, bodyProblem, smsParts, winbackText } from "@/lib/winback-rules";
import { startCampaignAction } from "../actions";

const n = (x: number) => x.toLocaleString("en-US");
const people = (x: number) => `${n(x)} ${x === 1 ? "customer" : "customers"}`;
const PILL = "inline-flex min-h-9 cursor-pointer items-center rounded-full px-3.5 text-[14px] text-muted shadow-[inset_0_0_0_1px_var(--color-line)] has-[:checked]:bg-ink has-[:checked]:text-white has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2";

export function Compose({ company, agreed, leftOut, counts, noDate, sample }: { company: string; agreed: number; leftOut: Array<{ why: string; count: number }>; counts: number[]; noDate: number; sample: string | null }) {
  const [pick, setPick] = useState(0);
  const [name, setName] = useState<string>(STARTERS[0].name);
  const [body, setBody] = useState<string>(STARTERS[0].body);
  const [perDay, setPerDay] = useState<number>(50);
  const [registered, setRegistered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = counts[pick];
  const text = winbackText(body, company, sample);
  const parts = smsParts(text);
  const days = Math.ceil(total / perDay);
  const problem = bodyProblem(body);

  async function start() {
    if (!window.confirm(`Text ${people(total)}, up to ${perDay} a day?`)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await startCampaignAction({ name, body, months: MONTHS[pick].months, perDay, registered });
      if (r?.error) setError(r.error);
      setBusy(Boolean(!r?.error));
    } catch {
      setError("The connection dropped. Check Win-back texts to see if it started before trying again.");
      setBusy(false);
    }
  }

  return (
    <div className="panel divide-y divide-line">
      <fieldset className="px-5 py-5">
        <legend className="h2 float-left w-full">Who gets it</legend>
        <p className="clear-both pt-1 text-[14px] text-muted">{people(agreed)} agreed to marketing texts.{leftOut.length ? ` Left out for now: ${leftOut.map((l) => `${n(l.count)} ${l.why}`).join("; ")}.` : ""}</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {MONTHS.map((m, i) => (
            <label key={m.months} className="flex cursor-pointer items-center gap-3 rounded-[12px] px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-line)] has-[:checked]:bg-paper has-[:checked]:shadow-[inset_0_0_0_1.5px_var(--color-ink)] has-[:disabled]:cursor-not-allowed has-[:disabled]:text-faint">
              <input type="radio" name="who" checked={pick === i} disabled={!counts[i]} onChange={() => setPick(i)} />
              <span className="flex-1 text-[15px]">{m.label}</span>
              <span className="num text-[15px]" style={{ fontWeight: 500 }}>{n(counts[i])}</span>
            </label>
          ))}
        </div>
        {noDate ? <p className="mt-3 text-[13px] text-muted">{people(noDate)} {noDate === 1 ? "has" : "have"} no service date, so {noDate === 1 ? "is" : "are"} only in “{MONTHS[0].label}”.</p> : null}
      </fieldset>

      <div className="px-5 py-5">
        <h2 className="h2">The message</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {STARTERS.map((s) => (
            <button key={s.name} type="button" className="btn-secondary btn-sm" onClick={() => { setBody(s.body); setName(s.name); }}>{s.name}</button>
          ))}
        </div>
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          <div className="space-y-4">
            <div>
              <label htmlFor="wb-body" className="label">Text</label>
              <textarea id="wb-body" rows={6} maxLength={MAX_BODY} value={body} onChange={(e) => setBody(e.target.value)} className="textarea" />
              <p className="mt-1.5 text-[13px] text-muted">{"{{first_name}} and {{company}} are filled in for each person."}</p>
            </div>
            <div>
              <label htmlFor="wb-name" className="label">Campaign name (only your team sees it)</label>
              <input id="wb-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className="input" />
            </div>
          </div>
          <div>
            <p className="label">What they get</p>
            <p className="rounded-[18px] rounded-bl-[4px] bg-paper px-4 py-3 text-[15px] leading-6 break-words text-ink">{text}</p>
            <p className="num mt-2 text-[13px] text-muted">{problem ?? (parts === 1 ? "Twilio charges this as 1 text each." : `Twilio charges this as ${parts} texts each.`)}</p>
          </div>
        </div>
      </div>

      <fieldset className="px-5 py-5">
        <legend className="h2 float-left w-full">How many a day</legend>
        <p className="clear-both pt-1 text-[14px] text-muted">Pick what your office can answer. They go out while you’re open, never on Sundays.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {PER_DAY.map((d) => (
            <label key={d} className={`num ${PILL}`}><input type="radio" name="per-day" className="sr-only" checked={perDay === d} onChange={() => setPerDay(d)} />{d}</label>
          ))}
        </div>
      </fieldset>

      <div className="rounded-b-[inherit] bg-paper px-5 py-5">
        <label className="flex cursor-pointer items-start gap-3 text-[14px] leading-6 text-ink">
          <input type="checkbox" checked={registered} onChange={(e) => setRegistered(e.target.checked)} className="mt-1.5" />
          <span>Our Twilio registration covers marketing texts. <span className="text-muted">Without that, phone companies can block your number, missed-call texts included.</span></span>
        </label>
        {error ? <p role="alert" className="mt-3 text-[14px] text-negative">{error}</p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="button" className="btn-primary" disabled={busy || !registered || !total || Boolean(problem)} onClick={start}>{busy ? "Starting…" : `Text ${people(total)}`}</button>
          {total ? <span className="num text-[14px] text-muted">Takes about {days} {days === 1 ? "working day" : "working days"}</span> : null}
        </div>
      </div>
    </div>
  );
}
