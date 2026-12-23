"use client";
import { useState, useTransition } from "react";
import type { WrittenEmail } from "@/lib/sales/email-writer";
import { gmailUrl, type Company } from "@/lib/sales/model";
import { logSentAction } from "../actions";
import { writeEmailAction } from "../write-email";

const pageName = (url: string) => { try { const p = new URL(url).pathname.replace(/\/$/, ""); return p ? decodeURIComponent(p.split("/").pop()!).replace(/\.\w+$/, "").replace(/[-_]+/g, " ") : "home page"; } catch { return "page"; } };

/** Drafts a first email from this company's own website, to edit and send from Gmail. Nothing is sent here. */
export function EmailWriter({ c, ai, missing }: { c: Pick<Company, "id" | "email" | "website" | "stage">; ai: boolean; missing: string[] }) {
  const [draft, setDraft] = useState<WrittenEmail | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [logged, setLogged] = useState(false);
  const [busy, setBusy] = useState<"rules" | "ai" | null>(null);
  const [logging, startLog] = useTransition();

  const write = async (withAi: boolean) => {
    if (draft && !window.confirm("Write it again? Your changes to this draft will be lost.")) return;
    setBusy(withAi ? "ai" : "rules"); setError("");
    try {
      const r = await writeEmailAction(c.id, withAi);
      if (r.ok) { setDraft(r.email); setLogged(false); } else setError(r.text);
    } catch { setError("That didn't work. Try again."); }
    setBusy(null);
  };
  const copy = async (what: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setNote(what); setTimeout(() => setNote(""), 1600); } catch { setNote("fail"); }
  };

  return (
    <div className="grid gap-3 border-b border-line px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[200px] flex-1">
          <h3 className="text-[14px] text-ink" style={{ fontWeight: 500 }}>Write one for this company</h3>
          <p className="text-[13px] text-muted">{c.website ? "ENQOR reads their website and starts with what it says. You edit it and send it." : "Add their website under Details, then ENQOR can write one from it."}</p>
        </div>
        {c.website ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${ai ? "btn-secondary" : "btn-primary"} btn-sm`} disabled={!!busy} onClick={() => write(false)}>{busy === "rules" ? "Reading their website…" : draft ? "Write it again" : "Write it"}</button>
            {ai ? <button type="button" className="btn-primary btn-sm" disabled={!!busy} onClick={() => write(true)}>{busy === "ai" ? "Reading and writing…" : "Write it with AI"}</button> : null}
          </div>
        ) : null}
      </div>
      {error ? <p role="alert" className="text-[13px] text-negative">{error}</p> : null}
      {draft ? (
        <>
          {missing.length ? <p className="text-[13px] text-warning">Add {missing.join(" and ")} in Settings. US law needs a mailing address in sales emails.</p> : null}
          {draft.notes.map((n) => <p key={n} className="text-[13px] text-warning">{n}</p>)}
          <div>
            <label className="label" htmlFor="ew-subject">Subject</label>
            <input id="ew-subject" className="input" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="ew-body">Email</label>
            <textarea id="ew-body" className="textarea" rows={16} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </div>
          {draft.used.length ? (
            <div className="rounded-[10px] border border-line bg-paper/50 p-3.5">
              <div className="mb-1.5 text-[13px] text-faint">What it&apos;s based on</div>
              <ul className="grid gap-1.5 text-[13px] text-muted">
                {draft.used.map((f, i) => (
                  <li key={i}>“{f.quote}” <a className="link whitespace-nowrap" href={f.url} target="_blank" rel="noopener noreferrer">{pageName(f.url)} ↗</a></li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {c.email ? <a href={gmailUrl(c.email, draft.subject, draft.body)} target="_blank" rel="noopener noreferrer" className="btn-primary btn-sm">Open in Gmail</a> : null}
            <button type="button" className="btn-secondary btn-sm" onClick={() => copy("subject", draft.subject)}>{note === "subject" ? "Copied" : "Copy subject"}</button>
            <button type="button" className="btn-secondary btn-sm" onClick={() => copy("body", draft.body)}>{note === "body" ? "Copied" : "Copy email"}</button>
            <button type="button" className="btn-secondary btn-sm" disabled={logging || logged} onClick={() => startLog(async () => { await logSentAction(c.id, "email", "Written for this company"); setLogged(true); })}>{logged ? "Logged ✓" : logging ? "Logging…" : "I sent it"}</button>
            {note === "fail" ? <span className="text-[13px] text-negative">Copy blocked. Select the text instead.</span> : null}
          </div>
          {!c.email ? <p className="text-[13px] text-faint">No email saved for this company. Copy the text into their contact form, or add an email under Details.</p> : null}
        </>
      ) : null}
    </div>
  );
}
