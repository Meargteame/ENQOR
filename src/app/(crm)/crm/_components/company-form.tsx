"use client";
import { useActionState } from "react";
import { Select } from "@/components/select";
import { SubmitButton } from "@/components/submit-button";
import { CRMS, SOURCES, STAGES, STAGE_LABEL, type Company } from "@/lib/sales/model";
import type { FormResult } from "../actions";
import { FormNote } from "./bits";

type Action = (prev: FormResult, fd: FormData) => Promise<FormResult>;

function Field({ name, label, c, type = "text", wide, placeholder }: { name: keyof Company; label: string; c?: Partial<Company>; type?: string; wide?: boolean; placeholder?: string }) {
  const v = c?.[name];
  return (
    <div className={wide ? "sm:col-span-2" : ""}>
      <label className="label" htmlFor={`f-${name}`}>{label}</label>
      <input id={`f-${name}`} name={name} type={type} defaultValue={v === null || v === undefined ? "" : String(v)} className="input" placeholder={placeholder} {...(type === "number" ? { min: 0, step: "any" } : {})} />
    </div>
  );
}

/** Add (no company) or edit. On add, a duplicate warning lets you save anyway. */
export function CompanyForm({ action, company }: { action: Action; company?: Company }) {
  const [state, formAction] = useActionState(action, {});
  const dupe = !company && state.ok === false && /already in your CRM/.test(state.text ?? "");
  const opt = (list: string[]) => [{ value: "", label: "—" }, ...list.map((x) => ({ value: x, label: x }))];
  return (
    <form action={formAction} className="grid gap-4">
      {company ? <input type="hidden" name="id" value={company.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="name" label="Company name *" c={company} wide />
        <Field name="owner_name" label="Owner / contact name" c={company} />
        <Field name="email" label="Email" type="email" c={company} />
        <Field name="phone" label="Phone" type="tel" c={company} />
        <Field name="website" label="Website" c={company} placeholder="coolairhvac.com" />
        <Field name="city" label="City" c={company} />
        <Field name="state" label="State" c={company} placeholder="TX" />
        <Field name="reviews" label="Google reviews" type="number" c={company} />
        <div>
          <label className="label">CRM they use</label>
          <Select name="crm" defaultValue={company?.crm ?? ""} options={opt(CRMS)} aria-label="CRM they use" />
        </div>
        <div>
          <label className="label">Where you found them</label>
          <Select name="source" defaultValue={company?.source ?? "Google Maps"} options={opt(SOURCES)} aria-label="Source" />
        </div>
        {company ? null : (
          <div>
            <label className="label">Stage</label>
            <Select name="stage" defaultValue="prospect" options={STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))} aria-label="Stage" />
          </div>
        )}
        <Field name="next_date" label="Next step date" type="date" c={company} />
        <Field name="tags" label="Tags" c={company} placeholder="busy season, referral" wide={!!company} />
        <div className="sm:col-span-2">
          <label className="label" htmlFor="f-notes">Notes</label>
          <textarea id="f-notes" name="notes" rows={3} defaultValue={company?.notes ?? ""} className="textarea" />
        </div>
      </div>
      {dupe ? <input type="hidden" name="confirm_dupe" value="1" /> : null}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending={company ? "Saving…" : "Adding…"}>{company ? "Save details" : dupe ? "Add anyway" : "Add company"}</SubmitButton>
        <FormNote state={state} />
      </div>
    </form>
  );
}
