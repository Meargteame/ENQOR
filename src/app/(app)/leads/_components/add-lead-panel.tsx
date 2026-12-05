import Link from "next/link";
import { SERVICE_LABEL, SERVICE_TYPES } from "@/lib/types";
import { SubmitButton } from "@/components/submit-button";
import { Select } from "@/components/select";
import { ServiceIcon } from "./shared";
import { createLeadManually } from "../../actions";

/** Right-side panel for a lead taken by phone, walk-in or referral. Opened with ?add=1, closed by a link. */
export function AddLeadPanel({ closeHref }: { closeHref: string }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="add-lead-h">
      <Link href={closeHref} aria-label="Close" className="absolute inset-0 bg-black/20" scroll={false} />
      <div id="add-lead" className="relative flex h-full w-full max-w-[440px] flex-col border-l border-line bg-white">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 id="add-lead-h" className="h2">Add a lead by hand</h2>
            <p className="mt-0.5 text-[13px] text-faint">Phone call, walk-in or referral.</p>
          </div>
          <Link href={closeHref} scroll={false} className="flex h-8 w-8 flex-none items-center justify-center border border-line text-muted hover:bg-paper hover:text-ink" aria-label="Close panel">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M3 3l8 8M11 3l-8 8" />
            </svg>
          </Link>
        </div>
        <form action={createLeadManually} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div>
              <label className="label" htmlFor="m-name">Name</label>
              <input id="m-name" name="name" className="input" autoComplete="off" autoFocus />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="m-phone">Phone</label>
                <input id="m-phone" name="phone" type="tel" className="input" placeholder="(512) 555-0100" />
              </div>
              <div>
                <label className="label" htmlFor="m-email">Email</label>
                <input id="m-email" name="email" type="email" className="input" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="m-service">Service</label>
              <Select
                id="m-service"
                name="service_type"
                defaultValue=""
                options={[
                  { value: "", label: "Work it out from the notes", hint: "We read the notes for words like “no heat”" },
                  ...SERVICE_TYPES.map((s) => ({ value: s as string, label: SERVICE_LABEL[s], icon: <ServiceIcon type={s} /> })),
                ]}
              />
            </div>
            <div>
              <label className="label" htmlFor="m-notes">Notes</label>
              <textarea id="m-notes" name="message" rows={5} className="textarea" placeholder="What they need, when they are home, anything urgent" />
            </div>
            <label className="flex items-start gap-2.5 rounded-[10px] border border-line bg-paper px-3 py-2.5 text-[14px] text-muted">
              <input type="checkbox" name="sms_consent" className="mt-1 h-4 w-4 flex-none accent-black" />
              <span>The customer agreed to receive texts</span>
            </label>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
            <Link href={closeHref} scroll={false} className="btn-secondary">Cancel</Link>
            <SubmitButton pending="Adding…">Add lead</SubmitButton>
          </div>
        </form>
      </div>
    </div>
  );
}
