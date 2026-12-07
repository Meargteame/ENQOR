"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { createApiKeyAction, type CreateKeyState } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { SecretReveal } from "./secret-reveal";

/** Name field + Create. After creating, shows the full key once with a copy button. */
export function CreateKey() {
  const [state, action] = useActionState<CreateKeyState, FormData>(createApiKeyAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    if (state.key) formRef.current?.reset();
  }, [state.key]);

  return (
    <div>
      <form ref={formRef} action={action} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor="key-name" className="label">New key name</label>
          <input id="key-name" name="name" required maxLength={60} placeholder="e.g. Website backend" className="input" autoComplete="off" />
        </div>
        <SubmitButton className="btn-primary" pending="Creating…">Create key</SubmitButton>
      </form>
      {state.error ? <p role="alert" className="px-5 pb-4 text-[13px] text-negative">{state.error}</p> : null}
      {state.key && dismissed !== state.key ? (
        <div className="mx-5 mb-5">
          <SecretReveal
            key={state.key}
            title={<>“{state.name}” is ready. Copy it now. You won’t see it again.</>}
            secret={state.key}
            onDone={() => setDismissed(state.key!)}
          />
        </div>
      ) : null}
    </div>
  );
}
