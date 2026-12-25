"use client";
import { useActionState, useMemo, useState, useTransition } from "react";
import { isOptedOut } from "@/lib/sales/model";
import { Select } from "@/components/select";
import { SubmitButton } from "@/components/submit-button";
import { LOST_REASONS, SETUP_STEPS, STAGES, STAGE_LABEL, fillTemplate, gmailUrl, type Company, type SalesSettings, type Stage, type Template } from "@/lib/sales/model";
import { logSentAction, openClientAction, pilotAction, setupStepAction, stageAction } from "../actions";
import { FormNote } from "./bits";

/** Stage picker. Picking Lost asks for a reason before saving. */
export function StageForm({ c, lose }: { c: Pick<Company, "id" | "stage" | "lost_reason">; lose?: boolean }) {
  const [stage, setStage] = useState<Stage>(lose ? "lost" : c.stage);
  const changed = stage !== c.stage;
  if (isOptedOut(c)) return <p className="text-[14px] text-muted">Lost. They asked for no more emails, so this can&apos;t be changed.</p>;
  return (
    <form action={stageAction} className="grid gap-3">
      <input type="hidden" name="id" value={c.id} />
      <Select key={`${c.stage}-${lose}`} name="stage" defaultValue={stage} options={STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))} onChange={(v) => setStage(v as Stage)} aria-label="Stage" />
      {stage === "lost" && changed ? (
        <div>
          <label className="label">Why was it lost?</label>
          <Select name="lost_reason" defaultValue="No reply" options={LOST_REASONS.map((r) => ({ value: r, label: r }))} aria-label="Lost reason" />
        </div>
      ) : null}
      {c.stage === "lost" && c.lost_reason && !changed ? <p className="text-[13px] text-muted">Reason: {c.lost_reason}</p> : null}
      {changed ? <SubmitButton pending="Saving…" className="btn-primary btn-sm justify-self-start">Move to {STAGE_LABEL[stage]}</SubmitButton> : null}
    </form>
  );
}

/** Pick a template, see it filled in, copy it or open it in Gmail, then log it. */
export function EmailBox({ c, templates, settings }: { c: Pick<Company, "id" | "name" | "owner_name" | "city" | "email" | "stage">; templates: Template[]; settings: Pick<SalesSettings, "your_name" | "address" | "youtube"> }) {
  const firstEmail = c.stage === "prospect";
  const [tid, setTid] = useState(templates[firstEmail ? 0 : Math.min(1, templates.length - 1)]?.id ?? "");
  const [copied, setCopied] = useState("");
  const [logged, setLogged] = useState(false);
  const [pending, start] = useTransition();
  const t = templates.find((x) => x.id === tid);
  const subject = useMemo(() => (t ? fillTemplate(t.subject, c, settings) : ""), [t, c, settings]);
  const body = useMemo(() => (t ? fillTemplate(t.body, c, settings) : ""), [t, c, settings]);
  const missing = [!settings.your_name && "your name", !settings.address && "mailing address"].filter(Boolean);

  if (!templates.length) return <p className="px-5 py-4 text-[14px] text-muted">No templates yet. Add one under Templates.</p>;
  const copy = async (what: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(""), 1600); } catch { setCopied("fail"); }
  };
  return (
    <div className="grid gap-3 px-5 py-4">
      <Select key={tid} name="template" defaultValue={tid} options={templates.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => { setTid(v); setLogged(false); }} aria-label="Template" />
      {missing.length ? <p className="text-[13px] text-warning">Add {missing.join(" and ")} in Settings — the law (CAN-SPAM) needs a mailing address in sales emails.</p> : null}
      <div className="rounded-[10px] border border-line bg-paper/50 p-3.5">
        <div className="text-[13px] text-faint">Subject</div>
        <div className="mb-2.5 text-[14px] text-ink" style={{ fontWeight: 500 }}>{subject}</div>
        <div className="max-h-[260px] overflow-auto text-[14px] whitespace-pre-wrap text-muted">{body}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {c.email ? (
          <a href={gmailUrl(c.email, subject, body)} target="_blank" rel="noopener noreferrer" className="btn-primary btn-sm">Open in Gmail</a>
        ) : null}
        <button type="button" className="btn-secondary btn-sm" onClick={() => copy("subject", subject)}>{copied === "subject" ? "Copied" : "Copy subject"}</button>
        <button type="button" className="btn-secondary btn-sm" onClick={() => copy("body", body)}>{copied === "body" ? "Copied" : "Copy email"}</button>
        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={pending || logged}
          onClick={() => start(async () => { await logSentAction(c.id, firstEmail ? "email" : "followup", t?.name ?? ""); setLogged(true); })}
        >
          {logged ? "Logged ✓" : pending ? "Logging…" : "I sent it"}
        </button>
        {copied === "fail" ? <span className="text-[13px] text-negative">Copy blocked — select the text instead.</span> : null}
      </div>
      {!c.email ? <p className="text-[13px] text-faint">No email saved for this company — copy the text, or add an email under Details.</p> : null}
    </div>
  );
}

export function SetupList({ id, setup }: { id: string; setup: Record<string, boolean> }) {
  const [state, setState] = useState(setup);
  const [, start] = useTransition();
  const doneCount = SETUP_STEPS.filter(([k]) => state[k]).length;
  return (
    <div>
      <div className="mb-2 text-[13px] text-faint">{doneCount} of {SETUP_STEPS.length} done</div>
      <ul className="grid gap-1">
        {SETUP_STEPS.map(([k, label]) => (
          <li key={k}>
            <label className="flex cursor-pointer items-center gap-2.5 rounded-[8px] px-1.5 py-1.5 text-[14px] hover:bg-paper">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--color-ink)]"
                checked={!!state[k]}
                onChange={(e) => { const on = e.target.checked; setState((s) => ({ ...s, [k]: on })); start(() => setupStepAction(id, k, on)); }}
              />
              <span className={state[k] ? "text-faint line-through" : "text-ink"}>{label}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PilotForm({ c }: { c: Company }) {
  const [state, action] = useActionState(pilotAction, {});
  const f = (name: keyof Company, label: string, type = "text") => (
    <div>
      <label className="label" htmlFor={`p-${name}`}>{label}</label>
      <input id={`p-${name}`} name={name} type={type} defaultValue={c[name] === null ? "" : String(c[name])} className="input" {...(type === "number" ? { min: 0, step: "any" } : {})} />
    </div>
  );
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={c.id} />
      <div className="grid grid-cols-2 gap-3">
        {f("pilot_start", "Texting went live", "date")}
        {f("pilot_end", "First month ends", "date")}
        {f("baseline_missed", "Missed calls / week before", "number")}
        {f("job_value", "Average job value ($)", "number")}
        {f("price", "Price / month ($)", "number")}
        {f("paid_since", "First payment", "date")}
      </div>
      <div>
        <label className="label" htmlFor="p-result">Result (what ENQOR did for them)</label>
        <textarea id="p-result" name="result" rows={2} defaultValue={c.result ?? ""} className="textarea" placeholder="Called back 14 missed calls, 3 booked jobs (~$1,900)" />
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton pending="Saving…" className="btn-secondary btn-sm">Save</SubmitButton>
        <FormNote state={state} />
      </div>
    </form>
  );
}

/** The one press that starts a client: the money has arrived, so open their account and send the form. */
export function OpenClientForm({ id, today, resend }: { id: string; today: string; resend: boolean }) {
  const [state, action] = useActionState(openClientAction, {});
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={id} />
      <div>
        <label className="label" htmlFor="oc-paid">Day the payment arrived</label>
        <input id="oc-paid" name="paid_on" type="date" defaultValue={today} className="input" />
      </div>
      <label className="flex items-start gap-2.5 text-[14px] text-ink">
        <input type="checkbox" name="arrived" value="1" defaultChecked={resend} className="mt-0.5 h-4 w-4 accent-[var(--color-ink)]" />
        <span>The first month is in my account</span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending="Opening…" className="btn-primary btn-sm">{resend ? "Send the form again" : "Open their setup"}</SubmitButton>
        <FormNote state={state} />
      </div>
    </form>
  );
}
