"use client";
import { useActionState } from "react";
import { connectTwilioAction, type ConnectState } from "../actions";
import { SubmitButton } from "@/components/submit-button";

/**
 * Bring your own Twilio in one step: paste the Account SID and auth token, press Connect. ENQOR
 * finds the number, points its calls and texts at ENQOR and saves it as the business's number.
 */
export function ConnectTwilio({ hints, connectedNumber }: { hints: Record<string, string> | null; connectedNumber: string | null }) {
  const [state, action] = useActionState<ConnectState, FormData>(connectTwilioAction, {});

  if (state.choose?.length) {
    return (
      <form action={action} className="space-y-4 px-5 py-5">
        <p className="text-[14px] text-ink">{state.text}</p>
        <fieldset className="space-y-2">
          <legend className="sr-only">Phone number</legend>
          {state.choose.map((n, i) => (
            <label key={n.sid} className="flex cursor-pointer items-center gap-3 rounded-[10px] border border-line px-4 py-3 text-[14px] hover:bg-paper">
              <input type="radio" name="number_sid" value={n.sid} defaultChecked={i === 0} className="accent-black" />
              <span className="num text-ink">{n.phone}</span>
              {n.name && n.name !== n.phone ? <span className="text-muted">{n.name}</span> : null}
            </label>
          ))}
        </fieldset>
        <SubmitButton className="btn-primary" pending="Connecting…">Use this number</SubmitButton>
      </form>
    );
  }

  const saved = (k: string) => hints?.[k];
  return (
    <form key={state.at ?? 0} action={action} className="space-y-4 px-5 py-5">
      <div>
        <label htmlFor="tw-sid" className="label">Account SID</label>
        <input
          id="tw-sid"
          name="account_sid"
          autoComplete="off"
          spellCheck={false}
          required
          defaultValue={state.values?.account_sid ?? saved("account_sid") ?? ""}
          placeholder="AC…"
          className="input font-mono"
        />
      </div>
      <div>
        <label htmlFor="tw-token" className="label">Auth token</label>
        <input
          id="tw-token"
          name="auth_token"
          type="password"
          autoComplete="off"
          spellCheck={false}
          required={!saved("auth_token")}
          placeholder={saved("auth_token") ? `Saved (${saved("auth_token")}). Leave blank to keep it.` : "32 characters"}
          className="input font-mono"
        />
        <p className="mt-1.5 text-[12px] text-faint">Both are on the Twilio Console home page, under Account Info.</p>
      </div>
      <details className="text-[13px] text-muted">
        <summary className="cursor-pointer">Using a Messaging Service? (optional)</summary>
        <div className="mt-3">
          <label htmlFor="tw-mg" className="label">Messaging Service SID</label>
          <input
            id="tw-mg"
            name="messaging_service_sid"
            autoComplete="off"
            spellCheck={false}
            defaultValue={state.values?.messaging_service_sid ?? saved("messaging_service_sid") ?? ""}
            placeholder="MG…"
            className="input font-mono"
          />
          <p className="mt-1.5 text-[12px] text-faint">Only if your texting registration (A2P) is on a Messaging Service. Set its incoming messages to “Defer to sender’s webhook”.</p>
        </div>
      </details>
      {state.text ? (
        <p role={state.ok ? "status" : "alert"} className={`text-[13px] ${state.ok ? "text-positive" : "text-negative"}`}>{state.text}</p>
      ) : null}
      <SubmitButton className="btn-primary" pending="Connecting…">{connectedNumber ? "Reconnect" : "Connect"}</SubmitButton>
    </form>
  );
}
