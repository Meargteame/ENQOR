"use client";
import { useActionState, useOptimistic, useRef, useState, useTransition } from "react";
import { SubmitButton } from "@/components/submit-button";
import type { Template } from "@/lib/sales/model";
import type { SalesTask } from "@/lib/sales/data";
import { importBackupAction, importCsvAction, saveTemplateAction, settingsAction, taskNoteAction, testDigestAction, toggleTaskAction, type FormResult } from "../actions";
import { FormNote } from "./bits";

export function TemplateForm({ t }: { t: Template }) {
  const [state, action] = useActionState(saveTemplateAction, {});
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={t.id} />
      <div>
        <label className="label" htmlFor={`n-${t.id}`}>Name</label>
        <input id={`n-${t.id}`} name="name" defaultValue={t.name} className="input" required />
      </div>
      <div>
        <label className="label" htmlFor={`s-${t.id}`}>Subject</label>
        <input id={`s-${t.id}`} name="subject" defaultValue={t.subject} className="input" />
      </div>
      <div>
        <label className="label" htmlFor={`b-${t.id}`}>Email</label>
        <textarea id={`b-${t.id}`} name="body" defaultValue={t.body} rows={9} className="textarea" />
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton pending="Saving…" className="btn-primary btn-sm">Save</SubmitButton>
        <FormNote state={state} />
      </div>
    </form>
  );
}

export function TaskRow({ t }: { t: SalesTask }) {
  const [done, setDone] = useOptimistic(!!t.done_at);
  const [, start] = useTransition();
  const [note, setNote] = useState(t.note ?? "");
  const [open, setOpen] = useState(!!t.note);
  const saved = useRef(t.note ?? "");
  return (
    <div className="flex items-start gap-3 py-3">
      <input
        type="checkbox"
        aria-label={t.title}
        className="mt-0.5 h-[18px] w-[18px] flex-none accent-[var(--color-ink)]"
        checked={done}
        onChange={(e) => { const on = e.target.checked; start(async () => { setDone(on); await toggleTaskAction(t.id, on); }); }}
      />
      <div className="min-w-0 flex-1">
        <div className={`text-[15px] ${done ? "text-faint line-through" : "text-ink"}`} style={{ fontWeight: 500 }}>{t.title}</div>
        {t.how ? <div className="mt-0.5 text-[14px] text-muted">{t.how}</div> : null}
        {open ? (
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => { if (note !== saved.current) { saved.current = note; start(() => taskNoteAction(t.id, note)); } }}
            rows={2}
            className="textarea mt-2"
            placeholder="Your note (saves when you click away)"
            aria-label={`Note for ${t.title}`}
          />
        ) : (
          <button type="button" onClick={() => setOpen(true)} className="mt-1 text-[13px] text-faint hover:text-ink">+ Note</button>
        )}
      </div>
    </div>
  );
}

function readFile(input: HTMLInputElement | null, then: (text: string) => void) {
  const f = input?.files?.[0];
  if (!f) return;
  f.text().then(then);
}

export function CsvImport() {
  const [state, action] = useActionState<FormResult, FormData>(importCsvAction, {});
  const [text, setText] = useState("");
  const file = useRef<HTMLInputElement>(null);
  return (
    <form action={action} className="grid gap-3">
      <p className="text-[14px] text-muted">In Google Sheets: File → Download → CSV, then pick the file (or paste it). Needs a header row with at least a name column; email, owner, phone, website, city, state, reviews, notes are picked up too. Duplicates are skipped.</p>
      <input ref={file} type="file" accept=".csv,text/csv" className="text-[14px]" onChange={() => readFile(file.current, setText)} aria-label="CSV file" />
      <textarea name="csv" value={text} onChange={(e) => setText(e.target.value)} rows={5} className="textarea font-mono text-[12px]" placeholder={"Company,Owner,Email,City,State\nCool Air HVAC,Mike,mike@coolair.com,Austin,TX"} aria-label="CSV text" />
      <div className="flex items-center gap-3">
        <SubmitButton pending="Importing…" className="btn-primary btn-sm">Import companies</SubmitButton>
        <FormNote state={state} />
      </div>
    </form>
  );
}

export function BackupImport() {
  const [state, action] = useActionState<FormResult, FormData>(importBackupAction, {});
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const file = useRef<HTMLInputElement>(null);
  return (
    <form action={action} className="grid gap-3">
      <p className="text-[14px] text-muted">In ENQOR-CRM.html click <b className="text-ink">Backup</b> to download a .json file, then pick it here. Companies, timeline and templates come across; ones already here are skipped.</p>
      <input ref={file} type="file" accept=".json,application/json" className="text-[14px]" onChange={() => { setName(file.current?.files?.[0]?.name ?? ""); readFile(file.current, setText); }} aria-label="Backup file" />
      <input type="hidden" name="backup" value={text} />
      <div className="flex items-center gap-3">
        <SubmitButton pending="Importing…" className="btn-primary btn-sm">{name ? `Import ${name}` : "Import backup"}</SubmitButton>
        <FormNote state={state} />
      </div>
    </form>
  );
}

export function TestDigest() {
  const [state, action] = useActionState<FormResult, FormData>(testDigestAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <SubmitButton pending="Sending…" className="btn-secondary btn-sm">Send me a test now</SubmitButton>
      <FormNote state={state} />
    </form>
  );
}

export function SettingsForm({ s }: { s: import("@/lib/sales/model").SalesSettings }) {
  const [state, action] = useActionState<FormResult, FormData>(settingsAction, {});
  const f = (name: string, label: string, value: string | number | null, opts: { type?: string; hint?: string; wide?: boolean; placeholder?: string } = {}) => (
    <div className={opts.wide ? "sm:col-span-2" : ""}>
      <label className="label" htmlFor={`st-${name}`}>{label}</label>
      <input id={`st-${name}`} name={name} type={opts.type ?? "text"} defaultValue={value ?? ""} className="input" placeholder={opts.placeholder} />
      {opts.hint ? <p className="mt-1 text-[12px] text-faint">{opts.hint}</p> : null}
    </div>
  );
  return (
    <form action={action} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {f("your_name", "Your name (signs your emails)", s.your_name)}
        {f("youtube", "YouTube demo link", s.youtube, { placeholder: "https://youtu.be/…" })}
        {f("address", "Mailing address", s.address, { wide: true, hint: "Required by US law (CAN-SPAM) in cold emails. A PO box or virtual address is fine." })}
        {f("daily_goal", "Emails a day", s.daily_goal, { type: "number", hint: "50 at most, follow-ups included. More than that can get your Gmail blocked." })}
        {f("followup_days", "Follow up after (days)", s.followup_days, { type: "number" })}
        {f("timezone", "Your timezone", s.timezone, { hint: "e.g. Africa/Addis_Ababa" })}
        {f("digest_hour", "Morning email hour (0–23)", s.digest_hour, { type: "number" })}
      </div>
      <label className="flex items-center gap-2.5 text-[14px] text-ink">
        <input type="checkbox" name="morning_email" defaultChecked={s.morning_email} className="h-4 w-4 accent-[var(--color-ink)]" />
        Email me each morning: who to follow up with, overdue, first months ending
      </label>
      <div className="flex items-center gap-3">
        <SubmitButton pending="Saving…">Save settings</SubmitButton>
        <FormNote state={state} />
      </div>
    </form>
  );
}
