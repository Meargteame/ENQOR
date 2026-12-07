"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { createEndpointAction, sendTestAction, type CreateEndpointState, type SendResult } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { SecretReveal } from "./secret-reveal";

type EventOption = { type: string; label: string; hint: string };
const DEFAULT_EVENTS = ["lead.created", "call.missed", "lead.booked"];

/** URL + optional label + event chips. Shows the signing secret once after adding. */
export function AddEndpoint({ events, startOpen }: { events: EventOption[]; startOpen: boolean }) {
  const [state, action] = useActionState<CreateEndpointState, FormData>(createEndpointAction, {});
  const [open, setOpen] = useState(startOpen);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.secret) {
      formRef.current?.reset();
      setOpen(false);
    }
  }, [state.secret, state.at]);

  return (
    <div>
      {state.secret && dismissed !== state.secret ? (
        <div className="px-5 pt-4">
          <SecretReveal
            key={state.secret}
            title={<>Endpoint added. This is its signing secret. Copy it now. You won’t see it again.</>}
            secret={state.secret}
            onDone={() => setDismissed(state.secret!)}
          />
        </div>
      ) : null}

      {open ? (
        <form key={state.at ?? 0} ref={formRef} action={action} className="space-y-4 px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
            <div className="min-w-0">
              <label htmlFor="wh-url" className="label">Endpoint address</label>
              <input id="wh-url" name="url" required inputMode="url" defaultValue={state.values?.url} placeholder="https://example.com/enqor-webhook" className="input" autoComplete="off" />
            </div>
            <div>
              <label htmlFor="wh-desc" className="label">Label (optional)</label>
              <input id="wh-desc" name="description" maxLength={80} defaultValue={state.values?.description} placeholder="e.g. Office spreadsheet" className="input" autoComplete="off" />
            </div>
          </div>
          <fieldset>
            <legend className="label">Send these events</legend>
            <div className="flex flex-wrap gap-2">
              {events.map((e) => (
                <label key={e.type} title={e.hint} className="cursor-pointer">
                  <input type="checkbox" name="events" value={e.type} defaultChecked={(state.values?.events ?? DEFAULT_EVENTS).includes(e.type)} className="peer sr-only" />
                  <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[13px] text-muted shadow-[inset_0_0_0_1px_var(--color-control)] transition-colors peer-checked:bg-[#fbe3ec] peer-checked:text-[#7d1f48] peer-checked:shadow-[inset_0_0_0_1px_rgb(161_42_94/0.35)] peer-focus-visible:ring-2 peer-focus-visible:ring-ink/30 hover:text-ink [&>svg]:hidden peer-checked:[&>svg]:block">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="m2.5 6.2 2.3 2.3 4.7-5" />
                    </svg>
                    {e.label}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {state.error ? <p role="alert" className="text-[13px] text-negative">{state.error}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton className="btn-primary" pending="Adding…">Add endpoint</SubmitButton>
            {!startOpen ? (
              <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            ) : null}
          </div>
        </form>
      ) : (
        <div className="px-5 py-4">
          <button type="button" className="btn-secondary btn-sm" onClick={() => setOpen(true)}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
              <path d="M7 2.5v9M2.5 7h9" />
            </svg>
            Add endpoint
          </button>
        </div>
      )}
    </div>
  );
}

/** "Send test" with the result inline. */
export function SendTest({ id }: { id: string }) {
  const [state, action] = useActionState<SendResult, FormData>(sendTestAction, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      {state.text ? (
        <span role="status" className={`max-w-[220px] truncate text-[12px] ${state.ok ? "text-positive" : "text-negative"}`} title={state.text}>
          {state.text}
        </span>
      ) : null}
      <SubmitButton className="btn-secondary btn-sm" pending="Sending…">Send test</SubmitButton>
    </form>
  );
}
