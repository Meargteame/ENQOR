"use client";
import { useState } from "react";
import { LEAD_STATUSES, LOST_REASONS, STATUS_LABEL, type LeadStatus } from "@/lib/types";
import { SubmitButton } from "./submit-button";
import { Select } from "./select";

/** Status picker: segmented radio chips (pipeline order), extra fields for quote / booked / lost. */
export function StatusForm({ action, current, primary = true }: { action: (fd: FormData) => Promise<void>; current: LeadStatus; primary?: boolean }) {
  const [status, setStatus] = useState<LeadStatus>(current);
  return (
    <form action={action} className="space-y-3">
      <fieldset>
        <legend className="sr-only">Status</legend>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-line bg-line">
          {LEAD_STATUSES.map((s) => {
            const on = status === s;
            return (
              <label
                key={s}
                className={`relative flex h-10 cursor-pointer items-center justify-center px-2 text-center text-[13px] transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[-2px] has-[:focus-visible]:outline-data ${
                  on ? "bg-ink text-white" : "bg-white text-muted hover:bg-paper hover:text-ink"
                }`}
                style={{ fontWeight: on ? 500 : 400 }}
              >
                <input type="radio" name="status" value={s} checked={on} onChange={() => setStatus(s)} className="sr-only" />
                {STATUS_LABEL[s]}
                {s === current ? (
                  <span className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${on ? "bg-lime" : "bg-data"}`} title="Current status" aria-label="(current)" />
                ) : null}
              </label>
            );
          })}
        </div>
      </fieldset>
      {status === "quote_sent" ? (
        <div>
          <label className="label" htmlFor="quote_amount">Quote amount (optional)</label>
          <input id="quote_amount" name="quote_amount" inputMode="decimal" className="input num" placeholder="$8,900" />
        </div>
      ) : null}
      {status === "booked" ? (
        <div>
          <label className="label" htmlFor="job_value">Job value (optional)</label>
          <input id="job_value" name="job_value" inputMode="decimal" className="input num" placeholder="$450" />
        </div>
      ) : null}
      {status === "lost" ? (
        <div>
          <label className="label" htmlFor="lost_reason">Why was it lost?</label>
          <Select
            id="lost_reason"
            name="lost_reason"
            defaultValue="other"
            options={LOST_REASONS.map((r) => ({ value: r as string, label: r.charAt(0).toUpperCase() + r.slice(1).replace(/_/g, " ") }))}
          />
        </div>
      ) : null}
      {status === current ? (
        <button type="submit" disabled className="btn-secondary w-full">Choose a new status</button>
      ) : (
        <SubmitButton className={`${primary ? "btn-primary" : "btn-secondary"} w-full`} pending="Updating…">Mark as {STATUS_LABEL[status].toLowerCase()}</SubmitButton>
      )}
    </form>
  );
}
