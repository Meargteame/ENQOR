"use client";
import { useState } from "react";
import { Select } from "@/components/select";
import { renderTemplate } from "@/lib/workflows/rules";

export type EditStep = { afterHours: number; channel: "sms" | "email"; text: string; subject: string };

const MAX_STEPS = 6;
const SMS_ICON = (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
    <path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v6a1.5 1.5 0 0 1-1.5 1.5H7l-3 2.5v-2.5A1.5 1.5 0 0 1 2.5 10Z" />
  </svg>
);
const EMAIL_ICON = (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
    <rect x="2" y="3.5" width="12" height="9" rx="1.5" />
    <path d="m2.5 4.5 5.5 4 5.5-4" />
  </svg>
);
const TONE = { sms: "bg-[#dbe6fb] text-[#1246cc]", email: "bg-[#ebe3fb] text-[#5b3fa8]" };

const toUnit = (h: number) => (h % 24 === 0 ? { n: h / 24, unit: "days" } : { n: h, unit: "hours" });
const whenLabel = (h: number) => {
  const { n, unit } = toUnit(h);
  return unit === "days" ? `Day ${n}` : `${n} h`;
};

/**
 * One follow-up sequence: switch, steps (wait → text or email → message), and a timeline preview.
 * Posts as JSON in a hidden field `seq_<name>`; the server sorts steps by time and checks them.
 */
export function SequenceEditor({
  name,
  title,
  trigger,
  stops,
  initial,
  sample,
  disabled = false,
}: {
  name: string;
  title: string;
  trigger: string;
  stops: string[];
  initial: { enabled: boolean; steps: EditStep[] };
  sample: Record<string, string>;
  disabled?: boolean;
}) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [steps, setSteps] = useState<Array<EditStep & { k: number }>>(() => initial.steps.map((x, k) => ({ ...x, k })));
  const nextKey = () => Math.max(-1, ...steps.map((x) => x.k)) + 1;
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, patch: Partial<EditStep>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const add = () => {
    const last = steps.at(-1)?.afterHours ?? 0;
    setSteps((s) => [...s, { k: nextKey(), afterHours: last + 48, channel: "sms", text: "Hi {{first_name}}, {{company}} here checking in. Still need a hand? Reply here. Reply STOP to opt out.", subject: "" }]);
    setOpen(steps.length);
  };
  const sorted = [...steps].sort((a, b) => a.afterHours - b.afterHours);
  const span = Math.max(48, ...steps.map((s) => s.afterHours)) * 1.06;

  return (
    <div className={enabled ? "" : "opacity-[0.72]"}>
      <input type="hidden" name={`seq_${name}`} value={JSON.stringify({ enabled, steps: steps.map((x) => ({ afterHours: x.afterHours, channel: x.channel, text: x.text, subject: x.subject })) })} />
      {/* Header: title + switch */}
      <div className="flex items-start justify-between gap-6 px-5 pt-4 pb-3">
        <div>
          <div className="text-[15px] text-ink" style={{ fontWeight: 500 }}>
            {title}
          </div>
          <p className="mt-0.5 text-[13px] text-muted">{trigger}</p>
        </div>
        <label className="relative mt-0.5 inline-flex flex-none cursor-pointer">
          <input type="checkbox" className="peer sr-only" checked={enabled} disabled={disabled} onChange={(e) => setEnabled(e.target.checked)} aria-label={`${title}: on or off`} />
          <span className="h-5 w-9 rounded-full bg-control transition-colors peer-checked:bg-data peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-data" aria-hidden />
          <span className="pointer-events-none absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform peer-checked:translate-x-4" aria-hidden />
        </label>
      </div>

      {/* Timeline preview */}
      <div className="px-5 pb-4">
        <div className="relative h-[58px] rounded-[12px] bg-paper px-4">
          <div className="absolute top-[22px] right-4 left-4 h-[2px] bg-[repeating-linear-gradient(90deg,var(--color-control)_0_4px,transparent_4px_8px)]" aria-hidden />
          <div className="absolute top-[16px] left-4 -translate-x-1/2" aria-hidden>
            <span className="block h-3.5 w-3.5 rounded-full bg-ink ring-4 ring-paper" />
          </div>
          <span className="absolute top-[34px] left-4 -translate-x-1/4 text-[11px] text-faint">Start</span>
          {sorted.map((s) => {
            const left = `calc(16px + (100% - 32px) * ${s.afterHours / span})`;
            return (
              <div key={s.k} className="absolute top-[12px] -translate-x-1/2" style={{ left }}>
                <span className={`grid h-[22px] w-[22px] place-items-center rounded-full ring-4 ring-paper ${TONE[s.channel]}`}>{s.channel === "sms" ? SMS_ICON : EMAIL_ICON}</span>
                <span className="num absolute top-[24px] left-1/2 -translate-x-1/2 text-[11px] whitespace-nowrap text-muted">{whenLabel(s.afterHours)}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Steps */}
      <ol className="divide-y divide-line border-t border-line">
        {steps.map((s, i) => {
          const { n, unit } = toUnit(s.afterHours);
          const isOpen = open === i;
          return (
            <li key={s.k} className="px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`grid h-7 w-7 flex-none place-items-center rounded-[9px] ${TONE[s.channel]}`}>{s.channel === "sms" ? SMS_ICON : EMAIL_ICON}</span>
                <span className="text-[14px] text-muted">After</span>
                <input
                  type="number"
                  min={1}
                  max={unit === "days" ? 90 : 2160}
                  value={n}
                  disabled={disabled}
                  aria-label={`Step ${i + 1}: wait`}
                  onChange={(e) => {
                    const v = Math.max(1, Math.round(Number(e.target.value) || 1));
                    set(i, { afterHours: unit === "days" ? v * 24 : v });
                  }}
                  className="input num h-8 w-[64px] text-right"
                />
                <div className="w-[96px]">
                  <Select
                    name={`_${name}_${s.k}_unit`}
                    aria-label={`Step ${i + 1}: unit`}
                    defaultValue={unit}
                    disabled={disabled}
                    onChange={(v) => set(i, { afterHours: v === "days" ? Math.max(1, Math.round(s.afterHours / 24)) * 24 : s.afterHours })}
                    options={[
                      { value: "hours", label: "hours" },
                      { value: "days", label: "days" },
                    ]}
                  />
                </div>
                <span className="text-[14px] text-muted">send</span>
                <div className="w-[132px]">
                  <Select
                    name={`_${name}_${s.k}_channel`}
                    aria-label={`Step ${i + 1}: channel`}
                    defaultValue={s.channel}
                    disabled={disabled}
                    onChange={(v) => set(i, { channel: v as "sms" | "email", subject: s.subject || (v === "email" ? "Following up — {{company}}" : "") })}
                    options={[
                      { value: "sms", label: "a text", icon: SMS_ICON },
                      { value: "email", label: "an email", icon: EMAIL_ICON },
                    ]}
                  />
                </div>
                <div className="ml-auto flex items-center gap-1">
                  <button type="button" onClick={() => setOpen(isOpen ? null : i)} className="h-8 rounded-full px-3 text-[13px] text-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-ink">
                    {isOpen ? "Done" : "Edit message"}
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setSteps((x) => x.filter((_, j) => j !== i));
                      setOpen(null);
                    }}
                    aria-label={`Remove step ${i + 1}`}
                    className="grid h-8 w-8 place-items-center rounded-full text-faint hover:bg-negative-bg hover:text-negative"
                  >
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                      <path d="m4 4 8 8M12 4l-8 8" />
                    </svg>
                  </button>
                </div>
              </div>
              {!isOpen ? (
                <p className="mt-1.5 truncate pl-9 text-[13px] text-faint">
                  {s.channel === "email" ? <span className="text-muted">{renderTemplate(s.subject, sample)} — </span> : null}
                  {renderTemplate(s.text, sample)}
                </p>
              ) : (
                <div className="mt-3 space-y-2 pl-9">
                  {s.channel === "email" ? (
                    <input value={s.subject} onChange={(e) => set(i, { subject: e.target.value })} maxLength={200} aria-label="Email subject" placeholder="Subject" className="input" />
                  ) : null}
                  <textarea
                    value={s.text}
                    onChange={(e) => set(i, { text: e.target.value })}
                    rows={s.channel === "email" ? 6 : 3}
                    maxLength={s.channel === "email" ? 5000 : 640}
                    aria-label="Message"
                    className="input min-h-[80px] py-2 leading-6"
                  />
                  <div className="rounded-[12px] bg-paper px-3.5 py-2.5 text-[13px] leading-5 whitespace-pre-wrap text-muted">
                    <span className="mb-1 block text-[11px] tracking-[0.04em] text-faint uppercase">Preview</span>
                    {renderTemplate(s.text, sample)}
                  </div>
                  {s.channel === "sms" && !/\bstop\b/i.test(s.text) ? (
                    <p className="text-[12px] text-faint">“Reply STOP to opt out.” will be added, as required for automated texts.</p>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
        <button
          type="button"
          onClick={add}
          disabled={disabled || steps.length >= MAX_STEPS}
          className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] text-ink shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-paper disabled:opacity-40"
          style={{ fontWeight: 500 }}
        >
          <svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <path d="M7 2.5v9M2.5 7h9" />
          </svg>
          Add a step
        </button>
        <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-faint">
          Stops when
          {stops.map((x) => (
            <span key={x} className="rounded-full bg-paper px-2 py-0.5 text-muted">
              {x}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
