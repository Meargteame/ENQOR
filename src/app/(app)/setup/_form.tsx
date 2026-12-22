"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { Select } from "@/components/select";
import type { Day, Window } from "@/lib/settings";
import { AUTHORIZATION, BUSINESS_TYPES, JOB_POSITIONS, US_STATES, type FieldErrors, type SetupForm } from "@/lib/onboarding/form";
import { CARRIERS } from "@/lib/onboarding/forwarding";
import { ZONES } from "@/app/onboarding/zones";
import { HoursEditor } from "../settings/_components/hours-editor";
import { submitSetupAction } from "./actions";

const DAYS: Array<[Day, string]> = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]];
type Start = Partial<Omit<SetupForm, "ein" | "authorizedAt">> & { hours: Record<Day, Window[]>; timezone: string };

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line px-5 py-7 first:border-t-0 sm:px-7">
      <h2 className="text-[18px] text-ink" style={{ fontWeight: 500 }}>{title}</h2>
      {note ? <p className="mt-1 max-w-[62ch] text-[14px] text-muted">{note}</p> : null}
      <div className="mt-5 grid gap-x-4 gap-y-5 sm:grid-cols-6">{children}</div>
    </section>
  );
}

/** The one form. Six columns on a computer, one on a phone. Every problem shows next to its own field. */
export function SetupFormView({ start, now, quiet, correcting }: { start: Start; now: { day: string; minutes: number }; quiet: { start: string; end: string }; correcting: boolean }) {
  const [state, action, busy] = useActionState(submitSetupAction, {});
  const [ok, setOk] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const errors: FieldErrors = state.errors ?? {};
  const count = Object.keys(errors).length;

  // After a refused send, go to the first thing to fix.
  useEffect(() => {
    if (state.errors) form.current?.querySelector<HTMLElement>("[data-problem]")?.scrollIntoView({ block: "center" });
  }, [state]);

  const wrap = (name: keyof FieldErrors, label: string, span: string, hint: string | null, control: React.ReactNode) => (
    <div className={span} data-problem={errors[name] ? "" : undefined}>
      <label className="label" htmlFor={`su-${name}`}>{label}</label>
      {control}
      {errors[name] ? (
        <p id={`su-${name}-n`} className="mt-1.5 text-[13px] text-negative">{errors[name]}</p>
      ) : hint ? (
        <p id={`su-${name}-n`} className="mt-1.5 text-[13px] text-muted">{hint}</p>
      ) : null}
    </div>
  );
  const text = (name: keyof SetupForm, label: string, span: string, o: { hint?: string; type?: string; autoComplete?: string; inputMode?: "numeric" | "tel" | "email" | "url"; placeholder?: string } = {}) =>
    wrap(
      name,
      label,
      span,
      o.hint ?? null,
      <input
        id={`su-${name}`}
        name={name}
        type={o.type ?? "text"}
        inputMode={o.inputMode}
        autoComplete={o.autoComplete ?? "off"}
        placeholder={o.placeholder}
        defaultValue={(start as Record<string, unknown>)[name] ? String((start as Record<string, unknown>)[name]) : ""}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={errors[name] || o.hint ? `su-${name}-n` : undefined}
        className={`input h-12 text-[16px] ${errors[name] ? "border-negative" : ""}`}
      />,
    );
  const pick = (name: keyof SetupForm, label: string, span: string, options: Array<{ value: string; label: string }>, hint?: string) =>
    wrap(
      name,
      label,
      span,
      hint ?? null,
      <Select id={`su-${name}`} name={name} size="lg" options={[{ value: "", label: "Choose one" }, ...options]} defaultValue={String((start as Record<string, unknown>)[name] ?? "")} />,
    );

  return (
    <form
      ref={form}
      noValidate
      className="panel max-w-[860px] overflow-visible"
      onSubmit={(e) => {
        // Sent by hand so a refused form keeps everything that was typed.
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      {correcting ? <p className="border-b border-line bg-warning-bg px-5 py-3 text-[14px] text-ink sm:px-7">The carriers couldn&rsquo;t match some of these details. Please check them against your IRS letter, enter your EIN again and send the form.</p> : null}
      <Section title="Your business" note="US phone carriers check these before they let a business text. Use the exact name and address on your IRS letter.">
        {text("legalName", "Legal business name", "sm:col-span-4", { autoComplete: "organization" })}
        {pick("businessType", "Kind of company", "sm:col-span-2", [...BUSINESS_TYPES])}
        {text("ein", "EIN (business tax number)", "sm:col-span-3", { inputMode: "numeric", placeholder: "12-3456789", hint: "Used only for the carrier registration. We delete it once you're approved." })}
        {text("website", "Website", "sm:col-span-3", { inputMode: "url", autoComplete: "url", placeholder: "riverahvac.com" })}
        {text("street", "Street address", "sm:col-span-6", { autoComplete: "street-address" })}
        {text("city", "City", "sm:col-span-2", { autoComplete: "address-level2" })}
        {pick("state", "State", "sm:col-span-2", US_STATES.map((s) => ({ value: s, label: s })))}
        {text("zip", "ZIP code", "sm:col-span-2", { inputMode: "numeric", autoComplete: "postal-code" })}
      </Section>
      <Section title="Who we should contact" note="Someone who can act for the business. Urgent calls are sent to this mobile until you add your team.">
        {text("firstName", "First name", "sm:col-span-2", { autoComplete: "given-name" })}
        {text("lastName", "Last name", "sm:col-span-2", { autoComplete: "family-name" })}
        {pick("position", "Role", "sm:col-span-2", [...JOB_POSITIONS])}
        {text("email", "Work email", "sm:col-span-3", { type: "email", inputMode: "email", autoComplete: "email" })}
        {text("mobile", "Mobile", "sm:col-span-3", { type: "tel", inputMode: "tel", autoComplete: "tel" })}
      </Section>
      <Section title="Your calls" note="You keep your number. We only catch the calls you don't answer.">
        {text("businessPhone", "The number customers call", "sm:col-span-3", { type: "tel", inputMode: "tel" })}
        {pick("carrier", "Phone company for that number", "sm:col-span-3", CARRIERS)}
        {pick("timezone", "Time zone", "sm:col-span-3", ZONES.map(([value, label]) => ({ value, label })))}
        <div className="sm:col-span-6" data-problem={errors.hours ? "" : undefined}>
          <span className="label">When you&rsquo;re open</span>
          <div className="rounded-[12px] border border-line">
            <HoursEditor days={DAYS.map(([key, label]) => ({ key, label, windows: start.hours[key] }))} quiet={quiet} now={now} />
          </div>
          {errors.hours ? <p className="mt-1.5 text-[13px] text-negative">{errors.hours}</p> : null}
        </div>
      </Section>
      <div className="border-t border-line px-5 py-7 sm:px-7">
        <label className="flex cursor-pointer items-start gap-3 text-[15px] leading-relaxed text-ink" data-problem={errors.authorized ? "" : undefined}>
          <input type="checkbox" name="authorized" value="1" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-1 h-5 w-5 flex-none accent-[var(--color-action)]" />
          <span>{AUTHORIZATION}</span>
        </label>
        {errors.authorized ? <p className="mt-1.5 text-[13px] text-negative">{errors.authorized}</p> : null}
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <button type="submit" className="btn-primary h-11 px-6" disabled={busy} aria-busy={busy}>
            {busy ? "Sending…" : "Send my details"}
          </button>
          <p className="text-[14px] text-negative" role="status">
            {busy ? "" : state.problem ? state.problem : count ? `${count === 1 ? "One thing needs" : `${count} things need`} fixing above.` : ""}
          </p>
        </div>
      </div>
    </form>
  );
}
