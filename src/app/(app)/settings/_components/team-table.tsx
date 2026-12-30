"use client";
import { Fragment, useState } from "react";
import { Badge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Select } from "@/components/select";

export type TeamRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: "owner" | "admin" | "staff";
  notifySms: boolean;
  notifyEmail: boolean;
  /** Has turned on phone alerts on at least one device (each person does that on the device itself). */
  notifyPush: boolean;
  onCall: boolean;
  /** The person's own on-call switch (used when there's no weekly schedule). */
  onCallSwitch: boolean;
  inRotation: boolean;
  isYou: boolean;
  editable: boolean;
  canChangeRole: boolean;
  canRemove: boolean;
  save: (fd: FormData) => void | Promise<void>;
  remove: (fd: FormData) => void | Promise<void>;
};

const ROLE_LABEL = { owner: "Owner", admin: "Admin", staff: "Staff" } as const;
const ROLE_TONE = { owner: "info", admin: "dusk", staff: "neutral" } as const;

/** Team table: one row per member, an inline editor opens beneath the row. */
export function TeamTable({ rows, orgName }: { rows: TeamRow[]; orgName: string }) {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <table className="w-full table-fixed border-collapse text-left">
      <thead>
        <tr className="border-b border-line text-[13px] text-faint">
          <th scope="col" className="py-2.5 pr-3 pl-5" style={{ fontWeight: 400 }}>Member</th>
          <th scope="col" className="hidden w-[96px] px-3 py-2.5 sm:table-cell" style={{ fontWeight: 400 }}>Role</th>
          <th scope="col" className="hidden w-[150px] px-3 py-2.5 md:table-cell" style={{ fontWeight: 400 }}>Mobile for alerts</th>
          <th scope="col" className="hidden w-[200px] px-3 py-2.5 lg:table-cell" style={{ fontWeight: 400 }}>Alerts</th>
          <th scope="col" className="w-[150px] py-2.5 pr-5 pl-3"><span className="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => {
          const isOpen = open === m.id;
          const alerts = [m.notifySms && "Text", m.notifyEmail && "Email", m.notifyPush && "Phone", m.onCall && "On call", m.inRotation && "Gets new leads"].filter(Boolean) as string[];
          return (
            <Fragment key={m.id}>
              <tr className={`border-b border-line align-middle ${isOpen ? "bg-paper" : "hover:bg-paper"}`}>
                <td className="py-3.5 pr-3 pl-5">
                  <div className="truncate text-[14px] text-ink" style={{ fontWeight: 500 }}>
                    {m.name || m.email}
                    {m.isYou ? <span className="ml-1.5 text-faint" style={{ fontWeight: 400 }}>(you)</span> : null}
                  </div>
                  <div className="truncate text-[13px] text-faint">{m.email}</div>
                  <div className="mt-1.5 sm:hidden"><Badge tone={ROLE_TONE[m.role]}>{ROLE_LABEL[m.role]}</Badge></div>
                </td>
                <td className="hidden px-3 py-3.5 sm:table-cell">
                  <Badge tone={ROLE_TONE[m.role]}>{ROLE_LABEL[m.role]}</Badge>
                </td>
                <td className="num hidden px-3 py-3.5 text-[14px] text-muted md:table-cell">{m.phone || <span className="text-faint">Not set</span>}</td>
                <td className="hidden px-3 py-3.5 lg:table-cell">
                  {alerts.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {alerts.map((a) => (
                        <Badge key={a} tone={a === "On call" ? "positive" : a === "Gets new leads" ? "info" : "quiet"}>{a}</Badge>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[13px] text-faint">Off</span>
                  )}
                </td>
                <td className="py-3.5 pr-5 pl-3">
                  <div className="flex items-center justify-end gap-2">
                    {m.editable ? (
                      <button
                        type="button"
                        onClick={() => setOpen(isOpen ? null : m.id)}
                        aria-expanded={isOpen}
                        aria-controls={`member-${m.id}`}
                        className="btn-secondary btn-sm"
                      >
                        {isOpen ? "Close" : "Edit"}
                      </button>
                    ) : null}
                    {m.canRemove ? (
                      <form action={m.remove}>
                        <SubmitButton className="btn-danger btn-sm" pending="Removing…" confirm={`Remove ${m.name || m.email} from ${orgName}?`}>
                          Remove
                        </SubmitButton>
                      </form>
                    ) : null}
                  </div>
                </td>
              </tr>
              {isOpen ? (
                <tr id={`member-${m.id}`} className="border-b border-line bg-paper">
                  <td colSpan={5} className="px-5 pt-1 pb-5">
                    <form action={m.save} className="panel grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_0.8fr]">
                      <div>
                        <label className="label" htmlFor={`name-${m.id}`}>Name</label>
                        <input id={`name-${m.id}`} name="full_name" defaultValue={m.name} className="input" />
                      </div>
                      <div>
                        <label className="label" htmlFor={`phone-${m.id}`}>Mobile for alerts</label>
                        <input id={`phone-${m.id}`} name="phone" type="tel" defaultValue={m.phone} className="input num" />
                      </div>
                      <div>
                        <label className="label" htmlFor={`role-${m.id}`}>Role</label>
                        <Select
                          id={`role-${m.id}`}
                          name="role"
                          defaultValue={m.role}
                          disabled={!m.canChangeRole}
                          options={[
                            { value: "owner", label: "Owner" },
                            { value: "admin", label: "Admin" },
                            { value: "staff", label: "Staff" },
                          ]}
                        />
                      </div>
                      <fieldset className="sm:col-span-2 lg:col-span-3">
                        <legend className="label">Alerts</legend>
                        <div className="flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-ink">
                          <Check name="notify_sms" defaultChecked={m.notifySms}>Text alerts</Check>
                          <Check name="notify_email" defaultChecked={m.notifyEmail}>Email alerts</Check>
                          <Check name="on_call" defaultChecked={m.onCallSwitch}>On call (gets urgent enquiries after hours, unless the weekly schedule is on)</Check>
                          <Check name="in_rotation" defaultChecked={m.inRotation}>In the rotation (gets new leads when automatic assignment is on)</Check>
                        </div>
                      </fieldset>
                      <div className="-mx-4 -mb-4 flex items-center justify-end gap-2 border-t border-line bg-paper px-4 py-3 sm:col-span-2 lg:col-span-3">
                        <button type="button" className="btn-sm btn bg-white text-muted ring-1 ring-line ring-inset hover:text-ink" onClick={() => setOpen(null)}>
                          Cancel
                        </button>
                        <SubmitButton className="btn-primary btn-sm">Save member</SubmitButton>
                      </div>
                    </form>
                  </td>
                </tr>
              ) : null}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

function Check({ name, defaultChecked, children }: { name: string; defaultChecked?: boolean; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2.5">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="h-4 w-4 accent-black" />
      {children}
    </label>
  );
}
