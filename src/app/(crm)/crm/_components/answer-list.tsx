"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { gmailUrl } from "@/lib/sales/model";
import { EmptyState } from "@/components/ui";
import { checkAnswersAction, closeAnswerAction, sendAnswerAction, type Checked } from "../answer-actions";
import { answeredAction } from "../send-email";
import { Answers } from "./answers";

export type Waiting = { id: string; name: string; who: string; to: string; when: string; at: string; words: string; maybeNo: boolean; subject: string; body: string };

const said = (r: Checked) => {
  if (!r.ok) return r.reconnect ? "Google needs you to connect your Gmail again." : "Gmail couldn't be reached. Try again in a minute.";
  const parts = [r.no ? `${r.no} said no and won't be emailed again` : "", r.bounced ? `${r.bounced} bounced and moved to Lost` : ""].filter(Boolean);
  return parts.length ? `${parts.join(", and ")}.` : "";
};

export function AnswerList({ waiting, connected, reads, canConnect }: { waiting: Waiting[]; connected: boolean; reads: boolean; canConnect: boolean }) {
  const router = useRouter();
  const [looking, setLooking] = useState(reads);
  const [note, setNote] = useState("");
  const once = useRef(false);

  // Look while the page is open. Nothing looks when it's closed.
  useEffect(() => {
    if (!reads || once.current) return;
    once.current = true;
    checkAnswersAction().then((r) => { setNote(said(r)); router.refresh(); }).catch(() => setNote("Gmail couldn't be reached. Try again in a minute.")).finally(() => setLooking(false));
  }, [reads, router]);

  return (
    <>
      {looking ? <p className="mb-3 text-[14px] text-muted">Looking for new answers in your Gmail…</p> : note ? <p role="status" className="mb-3 text-[14px] text-muted">{note}</p> : null}
      {reads ? null : (
        <div className="panel mb-3.5 grid gap-3 px-5 py-4">
          <p className="text-[14px] text-muted">{canConnect ? <><a href="/crm/gmail/connect" className="link">Connect your Gmail{connected ? " again" : ""}</a> and ENQOR finds answers for you.</> : "ENQOR can find answers for you once your Gmail is connected, on the Emails page."} Until then, mark them here.</p>
          <Answers />
        </div>
      )}
      {waiting.length ? waiting.map((w, i) => <Answer key={`${w.id}${w.at}`} w={w} open={i === 0} connected={connected} />) : looking ? null : (
        <EmptyState title="Nobody is waiting for an answer." action={<Link href="/crm/today/emails" className="btn-secondary">Go to Emails</Link>} />
      )}
    </>
  );
}

function Answer({ w, open, connected }: { w: Waiting; open: boolean; connected: boolean }) {
  const [subject, setSubject] = useState(w.subject);
  const [body, setBody] = useState(w.body);
  const [writing, setWriting] = useState(open && !w.maybeNo);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const send = () => start(async () => {
    setError("");
    const r = await sendAnswerAction(w.id, subject, body).catch(() => ({ ok: false as const, text: "The connection dropped, so this one may have gone. Look in Gmail's Sent folder first." }));
    if (!r.ok) setError(r.text);
  });
  const no = () => { if (window.confirm(`${w.name} said no? ENQOR will never email them again. This can't be undone.`)) start(() => answeredAction(w.id, "no")); };

  return (
    <article className="panel mb-3.5 overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-5 py-3.5">
        <h2 className="h2"><Link href={`/crm/companies/${w.id}`}>{w.name}</Link></h2>
        <span className="flex-1 text-[13px] text-faint">{[w.who, w.when].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="grid gap-3 px-5 py-4">
        {w.words ? <blockquote className="max-w-[68ch] border-l-2 border-data pl-3.5 text-[15px] leading-6 whitespace-pre-wrap text-ink">{w.words}</blockquote> : <p className="text-[14px] text-muted">You marked that they answered. Their words are in your Gmail.</p>}
        {w.maybeNo ? <p className="text-[13px] text-warning">This may be a no. If it is, press They said no.</p> : null}
        {writing ? (
          <>
            <div className="text-[13px] text-faint">To {w.to}</div>
            <input aria-label="Subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
            <textarea aria-label="Your answer" className="textarea" rows={12} value={body} onChange={(e) => setBody(e.target.value)} />
          </>
        ) : null}
        {error ? <p role="alert" className="text-[13px] text-negative">{error}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3.5">
        {!writing ? <button type="button" className="btn-primary" onClick={() => setWriting(true)}>Write back</button>
          : connected ? <button type="button" className="btn-primary" disabled={busy} onClick={send}>{busy ? "Sending…" : "Send"}</button>
          : (
            <>
              <a className="btn-primary" href={gmailUrl(w.to, subject, body)} target="_blank" rel="noopener noreferrer">Open in Gmail</a>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => start(() => closeAnswerAction(w.id, "sent"))}>I sent it</button>
            </>
          )}
        <button type="button" className="btn-secondary" disabled={busy} onClick={no}>They said no</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => start(() => closeAnswerAction(w.id, "nothing"))}>No answer needed</button>
      </div>
    </article>
  );
}
