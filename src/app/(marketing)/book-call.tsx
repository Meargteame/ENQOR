"use client";
import { useActionState } from "react";
import { requestSetupCall, type CallRequestState } from "./actions";

/** The home page's main ask: a 15-minute setup call, with no account needed first. */
export function BookCallForm() {
  const [state, action, pending] = useActionState<CallRequestState, FormData>(requestSetupCall, {});
  if (state.ok) {
    return (
      <div className="hm-done" role="status">
        <p className="hm-h3">Thanks, I&apos;ll be in touch within a day.</p>
        <p>I&apos;ll email you to pick a time. Nothing to prepare yet.</p>
      </div>
    );
  }
  return (
    <form action={action} className="bk-form">
      <div className="bk-row">
        <label className="bk-field">
          <span>Your name</span>
          <input name="name" required autoComplete="name" maxLength={120} />
        </label>
        <label className="bk-field">
          <span>Company</span>
          <input name="company" required autoComplete="organization" maxLength={200} />
        </label>
      </div>
      <div className="bk-row">
        <label className="bk-field">
          <span>Email</span>
          <input name="email" type="email" required autoComplete="email" maxLength={200} />
        </label>
        <label className="bk-field">
          <span>Phone (optional)</span>
          <input name="phone" type="tel" autoComplete="tel" maxLength={40} />
        </label>
      </div>
      <label className="bk-field">
        <span>Best time for a call (optional)</span>
        <input name="when" maxLength={300} placeholder="e.g. weekday mornings, Central time" />
      </label>
      <label className="bk-trap" aria-hidden>
        Website <input name="website_url" tabIndex={-1} autoComplete="off" />
      </label>
      <button type="submit" className="sq-btn sq-btn-dark sq-btn-lg" disabled={pending}>
        {pending ? "Sending…" : "Book my 15-minute setup call"}
      </button>
      {state.error ? <p role="alert" className="hm-err">{state.error}</p> : null}
      <p className="bk-small">Free for 30 days, counted from the day your texting goes live. No card needed to start.</p>
    </form>
  );
}
