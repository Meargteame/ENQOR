"use client";
import { useActionState } from "react";
import { reencryptAction, type OpsResult } from "../actions";
import { SubmitButton } from "@/components/submit-button";

export function Reencrypt({ stale }: { stale: number }) {
  const [state, action] = useActionState<OpsResult, FormData>(reencryptAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <SubmitButton
        className={stale ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
        pending="Re-encrypting…"
        confirm={stale ? `Re-encrypt ${stale} ${stale === 1 ? "secret" : "secrets"} under the current key?` : undefined}
      >
        Re-encrypt secrets
      </SubmitButton>
      {state.text ? (
        <span role="status" className={`text-[13px] ${state.ok ? "text-positive" : "text-negative"}`}>{state.text}</span>
      ) : null}
    </form>
  );
}
