"use client";
import { useActionState } from "react";
import { saveCredentialsAction, testCredentialsAction, type CredState } from "../actions";
import { SubmitButton } from "@/components/submit-button";

export type FieldView = { key: string; label: string; secret: boolean; required: boolean; hint: string; placeholder?: string };

/** The details form. Secret fields are never pre-filled: blank keeps what is stored. */
export function CredentialsForm({ provider, fields, hints }: { provider: string; fields: FieldView[]; hints: Record<string, string> | null }) {
  const [state, action] = useActionState<CredState, FormData>(saveCredentialsAction, {});
  return (
    <form key={state.at ?? 0} action={action} className="space-y-4 px-5 py-5">
      <input type="hidden" name="provider" value={provider} />
      {fields.map((f) => {
        const saved = hints?.[f.key];
        return (
          <div key={f.key}>
            <label htmlFor={`cred-${f.key}`} className="label">{f.label}</label>
            <input
              id={`cred-${f.key}`}
              name={f.key}
              type={f.secret ? "password" : "text"}
              autoComplete="off"
              spellCheck={false}
              required={f.required && !(f.secret && saved)}
              defaultValue={f.secret ? "" : state.values?.[f.key] ?? saved ?? ""}
              placeholder={f.secret && saved ? `Saved (${saved}). Leave blank to keep it.` : f.placeholder}
              className="input"
            />
            <p className="mt-1.5 text-[12px] text-faint">{f.hint}</p>
          </div>
        );
      })}
      {state.text ? (
        <p role={state.ok ? "status" : "alert"} className={`text-[13px] ${state.ok ? "text-positive" : "text-negative"}`}>{state.text}</p>
      ) : null}
      <SubmitButton className="btn-primary" pending="Saving…">{hints ? "Save changes" : "Save"}</SubmitButton>
    </form>
  );
}

export function TestConnection({ provider }: { provider: string }) {
  const [state, action] = useActionState<CredState, FormData>(testCredentialsAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="provider" value={provider} />
      {state.text ? (
        <span role="status" className={`text-[13px] ${state.ok ? "text-positive" : "text-negative"}`}>{state.text}</span>
      ) : null}
      <SubmitButton className="btn-secondary btn-sm" pending="Checking…">Test connection</SubmitButton>
    </form>
  );
}
