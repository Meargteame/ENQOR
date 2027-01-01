"use client";
import { useActionState } from "react";
import { savePlanAction, type OpsResult } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { PLANS, usd, type PlanId } from "@/lib/offer";

/** Which plan a business pays for. What the plan doesn't include switches off for them straight away. */
export function PlanForm({ orgId, plan }: { orgId: string; plan: PlanId | null }) {
  const [result, action] = useActionState<OpsResult, FormData>(savePlanAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3 px-5 py-4 text-[14px]">
      <input type="hidden" name="org" value={orgId} />
      <select name="plan" defaultValue={plan ?? "none"} className="input w-auto" aria-label="Plan">
        <option value="none">No plan (every feature on)</option>
        {PLANS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}, {usd(p.monthly)} a month
          </option>
        ))}
      </select>
      <SubmitButton className="btn-secondary btn-sm" pending="Saving…">Save</SubmitButton>
      {result.text ? <p role="status" key={result.at} className={`text-[13px] ${result.ok ? "text-positive" : "text-negative"}`}>{result.text}</p> : null}
    </form>
  );
}
