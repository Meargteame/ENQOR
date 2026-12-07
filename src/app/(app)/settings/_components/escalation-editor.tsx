"use client";
import { useState } from "react";
import { Select, type SelectOption } from "@/components/select";

type Day = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
type Step = { afterMinutes: number; to: string; k: number };

const DAYS: Array<[Day, string]> = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
  ["sat", "Saturday"],
  ["sun", "Sunday"],
];
const MAX_STEPS = 4;

const Switch = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) => (
  <label className="relative mt-0.5 inline-flex flex-none cursor-pointer">
    <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
    <span className="h-5 w-9 rounded-full bg-control transition-colors peer-checked:bg-data peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-data" aria-hidden />
    <span className="pointer-events-none absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform peer-checked:translate-x-4" aria-hidden />
  </label>
);

/** Weekly on-call grid. Posts JSON in `on_call`. */
export function OnCallSchedule({
  initial,
  people,
  tonight,
}: {
  initial: { useSchedule: boolean; days: Record<Day, string | null> };
  people: SelectOption[];
  tonight: Day;
}) {
  const [use, setUse] = useState(initial.useSchedule);
  const [days, setDays] = useState(initial.days);
  const nameOf = (id: string | null) => people.find((p) => p.value === (id ?? ""))?.label ?? "Nobody";
  return (
    <div>
      <input type="hidden" name="on_call" value={JSON.stringify({ useSchedule: use, days })} />
      <div className="flex items-start justify-between gap-6 px-5 pt-4 pb-3">
        <div>
          <div className="text-[15px] text-ink" style={{ fontWeight: 500 }}>
            On-call schedule
          </div>
          <p className="mt-0.5 text-[13px] text-muted">
            {use ? (
              <>
                On call now: <span className="text-ink" style={{ fontWeight: 500 }}>{nameOf(days[tonight])}</span>. Each shift runs midday to midday, so Monday&apos;s person covers
                Monday evening and the early hours of Tuesday.
              </>
            ) : (
              "Off: whoever has “On call” ticked in Team gets urgent enquiries after hours."
            )}
          </p>
        </div>
        <Switch checked={use} onChange={setUse} label="Use a weekly on-call schedule" />
      </div>
      {use ? (
        <ul className="grid gap-px border-t border-line bg-line sm:grid-cols-2">
          {DAYS.map(([d, label]) => {
            const now = d === tonight;
            return (
              <li key={d} className={`flex items-center justify-between gap-3 px-5 py-2.5 ${now ? "bg-[#e9f2fd]" : "bg-white"}`}>
                <span className="flex items-center gap-2 text-[14px]">
                  <span className={now ? "text-data" : "text-ink"} style={{ fontWeight: now ? 600 : 500 }}>
                    {label}
                  </span>
                  {now ? <span className="rounded-full bg-data px-1.5 text-[10px] tracking-[0.04em] text-white uppercase">Now</span> : null}
                </span>
                <div className="w-[200px] flex-none">
                <Select
                  name={`_oncall_${d}`}
                  aria-label={`${label}: on call`}
                  defaultValue={days[d] ?? ""}
                  onChange={(v) => setDays((x) => ({ ...x, [d]: v || null }))}
                  options={people}
                />
                </div>
              </li>
            );
          })}
          <li aria-hidden className="hidden bg-white sm:block" />
        </ul>
      ) : null}
    </div>
  );
}

/** Escalation ladder + unanswered-reply rule. Posts JSON in `escalation`. */
export function EscalationLadder({
  initial,
  targets,
  targetMinutes,
}: {
  initial: { steps: Array<{ afterMinutes: number; to: string }>; replies: { enabled: boolean; minutes: number } };
  targets: SelectOption[];
  targetMinutes: number;
}) {
  const [steps, setSteps] = useState<Step[]>(() => initial.steps.map((s, k) => ({ ...s, k })));
  const [replies, setReplies] = useState(initial.replies);
  const set = (i: number, patch: Partial<Step>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const add = () =>
    setSteps((s) => [...s, { afterMinutes: (s.at(-1)?.afterMinutes ?? 0) + 30, to: "admins", k: Math.max(-1, ...s.map((x) => x.k)) + 1 }]);
  const payload = { steps: steps.map(({ afterMinutes, to }) => ({ afterMinutes, to })), replies };

  return (
    <div>
      <input type="hidden" name="escalation" value={JSON.stringify(payload)} />
      <div className="px-5 pt-4 pb-2">
        <div className="text-[15px] text-ink" style={{ fontWeight: 500 }}>
          If nobody gets to a new lead
        </div>
        <p className="mt-0.5 text-[13px] text-muted">
          Starts when the {targetMinutes}-minute response target is missed (10 minutes for urgent leads). Stops as soon as someone calls, texts or takes the lead.
        </p>
      </div>
      <ol className="relative px-5 pt-2 pb-3">
        <span aria-hidden className="absolute top-5 bottom-8 left-[33px] w-[2px] bg-[linear-gradient(var(--color-wait),var(--color-negative))]" />
        {steps.map((s, i) => (
          <li key={s.k} className="relative flex flex-wrap items-center gap-2 py-1.5">
            <span
              className={`relative z-10 grid h-7 w-7 flex-none place-items-center rounded-full text-[12px] text-white ${i === 0 ? "bg-wait" : i === steps.length - 1 ? "bg-negative" : "bg-[#d9773a]"}`}
              style={{ fontWeight: 600 }}
            >
              {i + 1}
            </span>
            {i === 0 ? (
              <span className="w-[166px] text-[14px] text-muted">At the target, tell</span>
            ) : (
              <span className="flex w-[166px] items-center gap-1.5 text-[14px] text-muted">
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={s.afterMinutes}
                  aria-label={`Step ${i + 1}: minutes after the target`}
                  onChange={(e) => set(i, { afterMinutes: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                  className="input num h-8 w-[64px] text-right"
                />
                min later, tell
              </span>
            )}
            <div className="w-[230px]">
              <Select name={`_esc_${s.k}`} aria-label={`Step ${i + 1}: who`} defaultValue={s.to} onChange={(v) => set(i, { to: v })} options={targets} />
            </div>
            {i > 0 ? (
              <button
                type="button"
                onClick={() => setSteps((x) => x.filter((_, j) => j !== i))}
                aria-label={`Remove step ${i + 1}`}
                className="grid h-8 w-8 place-items-center rounded-full text-faint hover:bg-negative-bg hover:text-negative"
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                  <path d="m4 4 8 8M12 4l-8 8" />
                </svg>
              </button>
            ) : null}
          </li>
        ))}
      </ol>
      <div className="px-5 pb-4">
        <button
          type="button"
          onClick={add}
          disabled={steps.length >= MAX_STEPS}
          className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] text-ink shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-paper disabled:opacity-40"
          style={{ fontWeight: 500 }}
        >
          <svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <path d="M7 2.5v9M2.5 7h9" />
          </svg>
          Add a step
        </button>
      </div>
      <div className="flex items-start justify-between gap-6 border-t border-line px-5 py-4">
        <div>
          <div className="text-[15px] text-ink" style={{ fontWeight: 500 }}>
            Replies nobody answers
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
            If a customer writes back and nobody calls, texts or updates the lead within
            <input
              type="number"
              min={5}
              max={720}
              value={replies.minutes}
              disabled={!replies.enabled}
              aria-label="Minutes before a reply escalates"
              onChange={(e) => setReplies((r) => ({ ...r, minutes: Math.max(5, Math.round(Number(e.target.value) || 5)) }))}
              className="input num h-7 w-[60px] text-right"
            />
            min, run the same steps.
          </p>
        </div>
        <Switch checked={replies.enabled} onChange={(v) => setReplies((r) => ({ ...r, enabled: v }))} label="Escalate unanswered replies" />
      </div>
    </div>
  );
}
