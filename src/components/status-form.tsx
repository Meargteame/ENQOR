"use client";
import { useState } from "react";
import { LEAD_STATUSES, LOST_REASONS, STATUS_LABEL, type LeadStatus } from "@/lib/types";
import { SubmitButton } from "./submit-button";
import { Select } from "./select";

/** Status picker: segmented radio chips (pipeline order), extra fields for quote / booked / lost. */
export function StatusForm({
  action,
  current,
  primary = true,
  canClose = true,
}: {
  action: (fd: FormData) => Promise<void>;
  current: LeadStatus;
  primary?: boolean;
  /** False: booked and lost are owner/admin-only here (and a closed lead can't be reopened). */
  canClose?: boolean;
}) {
  const [status, setStatus] = useState<LeadStatus>(current);
  const isClosing = (s: LeadStatus) => s === "booked" || s === "lost";
  const locked = (s: LeadStatus) => !canClose && s !== current && (isClosing(s) || isClosing(current));
  return (
    <form action={action} className="space-y-3">
      <fieldset>
        <legend className="sr-only">Status</legend>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
          {LEAD_STATUSES.map((s) => {
            const on = status === s;
            const off = locked(s);
            return (
              <label
                key={s}
                title={off ? "Only owners and admins can do this here" : undefined}
                className={`relative flex h-9 items-center justify-center rounded-full px-2 text-center text-[13px] transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-data ${
                  on
                    ? "cursor-pointer bg-ink text-white"
                    : off
                      ? "cursor-not-allowed bg-raised text-faint"
                      : "cursor-pointer bg-white text-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-ink hover:shadow-[inset_0_0_0_1px_var(--color-control)]"
                }`}
                style={{ fontWeight: on ? 500 : 400 }}
              >
                <input type="radio" name="status" value={s} checked={on} disabled={off} onChange={() => setStatus(s)} className="sr-only" />
                {STATUS_LABEL[s]}
                {s === current ? (
                  <span className={`absolute top-1 right-2 h-1.5 w-1.5 rounded-full ${on ? "bg-lime" : "bg-data"}`} title="Current status" aria-label="(current)" />
                ) : null}
              </label>
            );
          })}
        </div>
      </fieldset>
      {status === "quote_sent" && status !== current ? (
        <div>
          <label className="label" htmlFor="quote_amount">Quote amount (optional)</label>
          <input id="quote_amount" name="quote_amount" inputMode="decimal" className="input num" placeholder="$8,900" />
        </div>
      ) : null}
      {status === "booked" && status !== current && canClose ? (
        <div>
          <label className="label" htmlFor="job_value">Job value (optional)</label>
          <input id="job_value" name="job_value" inputMode="decimal" className="input num" placeholder="$450" />
        </div>
      ) : null}
      {status === "lost" && status !== current && canClose ? (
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
      {!canClose ? <p className="text-[12px] text-faint">Booked and lost are set by an owner or admin.</p> : null}
      {status === current ? (
        <button type="submit" disabled className="btn-secondary w-full">Choose a new status</button>
      ) : (
        <SubmitButton className={`${primary ? "btn-primary" : "btn-secondary"} w-full`} pending="Updating…">Mark as {STATUS_LABEL[status].toLowerCase()}</SubmitButton>
      )}
    </form>
  );
}
