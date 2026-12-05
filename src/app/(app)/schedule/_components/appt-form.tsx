"use client";
import { useState } from "react";
import { Select, type SelectOption } from "@/components/select";
import { SubmitButton } from "@/components/submit-button";
import { WINDOWS } from "./appt-bits";

const chip = (on: boolean) =>
  `h-8 rounded-full px-3 text-[13px] transition-colors ${on ? "bg-ink text-white" : "bg-surface text-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-ink"}`;

/** Book-a-visit form: what, who's going, which day, arrival window, note, and whether to text the customer. */
export function ApptForm({
  action,
  kinds,
  people,
  days,
  defaultTech,
  defaultKind = "service",
  canText,
  cantTextReason,
  idPrefix = "a",
}: {
  action: (fd: FormData) => void | Promise<void>;
  kinds: SelectOption[];
  people: SelectOption[];
  days: Array<{ label: string; value: string }>;
  defaultTech: string;
  defaultKind?: string;
  canText: boolean;
  cantTextReason?: string;
  idPrefix?: string;
}) {
  const [day, setDay] = useState(days[1]?.value ?? days[0]?.value ?? "");
  const [win, setWin] = useState<number | "custom">(0);
  const [start, setStart] = useState(WINDOWS[0].start);
  const [end, setEnd] = useState(WINDOWS[0].end);
  const pickWindow = (i: number) => {
    setWin(i);
    setStart(WINDOWS[i].start);
    setEnd(WINDOWS[i].end);
  };
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`${idPrefix}-kind`}>
            Visit
          </label>
          <Select id={`${idPrefix}-kind`} name="kind" defaultValue={defaultKind} options={kinds} />
        </div>
        <div>
          <label className="label" htmlFor={`${idPrefix}-tech`}>
            Technician
          </label>
          <Select id={`${idPrefix}-tech`} name="tech" defaultValue={defaultTech} options={people} />
        </div>
      </div>

      <div>
        <label className="label" htmlFor={`${idPrefix}-date`}>
          Day
        </label>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {days.map((d) => (
            <button key={d.value} type="button" onClick={() => setDay(d.value)} aria-pressed={day === d.value} className={chip(day === d.value)}>
              {d.label}
            </button>
          ))}
        </div>
        <input id={`${idPrefix}-date`} name="date" type="date" required value={day} onChange={(e) => setDay(e.target.value)} className="input num w-full sm:w-[200px]" />
      </div>

      <div>
        <span className="label">Arrival window</span>
        <div className="flex flex-wrap gap-1.5">
          {WINDOWS.map((w, i) => (
            <button key={w.label} type="button" onClick={() => pickWindow(i)} aria-pressed={win === i} className={chip(win === i)}>
              <span className="num">{w.label}</span>
            </button>
          ))}
          <button type="button" onClick={() => setWin("custom")} aria-pressed={win === "custom"} className={chip(win === "custom")}>
            Other time
          </button>
        </div>
        {win === "custom" ? (
          <div className="mt-2 flex items-center gap-2">
            <input aria-label="From" type="time" required value={start} onChange={(e) => setStart(e.target.value)} className="input num w-[130px]" />
            <span className="text-faint">to</span>
            <input aria-label="To" type="time" required value={end} onChange={(e) => setEnd(e.target.value)} className="input num w-[130px]" />
          </div>
        ) : null}
        <input type="hidden" name="start" value={start} />
        <input type="hidden" name="end" value={end} />
      </div>

      <div>
        <label className="label" htmlFor={`${idPrefix}-note`}>
          Note for the technician <span className="text-faint">(optional)</span>
        </label>
        <input id={`${idPrefix}-note`} name="note" className="input" placeholder="e.g. gate code 4411, unit is in the attic" maxLength={240} />
      </div>

      <label className={`flex items-start gap-3 rounded-[12px] px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--color-line)] ${canText ? "cursor-pointer" : "opacity-60"}`}>
        <span className="relative mt-0.5 inline-flex flex-none">
          <input type="checkbox" name="notify" defaultChecked={canText} disabled={!canText} className="peer sr-only" />
          <span className="h-5 w-9 rounded-full bg-control transition-colors peer-checked:bg-data peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-data" aria-hidden />
          <span className="pointer-events-none absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform peer-checked:translate-x-4" aria-hidden />
        </span>
        <span>
          <span className="block text-[14px] text-ink">Text the customer</span>
          <span className="block text-[13px] text-muted">{canText ? "A confirmation now and a reminder the day before." : cantTextReason}</span>
        </span>
      </label>

      <div className="flex justify-end">
        <SubmitButton pending="Booking…">Book visit</SubmitButton>
      </div>
    </form>
  );
}
