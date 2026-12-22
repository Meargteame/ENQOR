"use client";
import { useActionState } from "react";
import { saveAiAnsweringAction, type OpsResult } from "../actions";
import { SubmitButton } from "@/components/submit-button";

/** The switch for AI call answering, for one business. */
export function AiAnsweringForm({ orgId, enabled, monthlyCalls, facts, ready }: { orgId: string; enabled: boolean; monthlyCalls: number; facts: string | null; ready: boolean }) {
  const [result, action] = useActionState<OpsResult, FormData>(saveAiAnsweringAction, {});
  return (
    <form action={action} className="space-y-4 px-5 py-4 text-[14px]">
      <input type="hidden" name="org" value={orgId} />
      {ready ? null : (
        <p className="text-[13px] leading-5 text-muted">
          This server has no AI key yet, so it can&apos;t be switched on and costs nothing. Before the first switch-on, follow the checklist in docs/AI-ANSWERING.md.
        </p>
      )}
      <label className="flex items-start gap-3">
        <input type="checkbox" name="ai_on" defaultChecked={enabled} disabled={!ready && !enabled} className="mt-1 h-4 w-4 accent-ink" />
        <span>
          <span className="block text-ink">Answer their missed calls</span>
          <span className="block text-[13px] leading-5 text-muted">Every call it takes costs money, on Twilio and on the AI account.</span>
        </span>
      </label>
      <label className="block">
        <span className="block text-ink">Calls a month, at most</span>
        <input type="number" name="ai_monthly" min={1} max={1000} defaultValue={monthlyCalls} className="input num mt-1.5 w-28" />
      </label>
      <label className="block">
        <span className="block text-ink">What it may tell callers</span>
        <span className="block text-[13px] leading-5 text-muted">The business&apos;s own words: area served, services, visit price. It says nothing it wasn&apos;t told here.</span>
        <textarea name="ai_facts" rows={4} maxLength={800} defaultValue={facts ?? ""} className="input mt-1.5 h-auto w-full py-2" />
      </label>
      <div className="flex items-center gap-3">
        <SubmitButton className="btn-secondary btn-sm" pending="Saving…">Save</SubmitButton>
        {result.text ? <p role="status" key={result.at} className={`text-[13px] ${result.ok ? "text-positive" : "text-negative"}`}>{result.text}</p> : null}
      </div>
    </form>
  );
}
