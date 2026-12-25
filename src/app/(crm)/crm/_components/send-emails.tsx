"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { emailProblem } from "@/lib/sales/daily";
import { gmailUrl, type SalesSettings } from "@/lib/sales/model";
import type { Prepared } from "@/lib/sales/outreach";
import { EmptyState, Meter } from "@/components/ui";
import { checkAnswersAction } from "../answer-actions";
import { disconnectGmailAction, openedInGmailAction, sendEmailAction, skipEmailAction } from "../send-email";
import { Answers } from "./answers";

/** How long a press can be taken back. The email leaves after that. */
const UNDO_MS = 5000;
/** A new email has to be on screen this long before a press counts, so a double tap can't send one unread. */
const SEEN_MS = 700;
const AHEAD = 4;
const PLACE = "enqor-emails-place";
const FROM = "enqor-emails-from";

type Act = "send" | "log" | "skip";
type Pressed = { p: Prepared; act: Act; timer: ReturnType<typeof setTimeout> };
const stored = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const store = (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* private window: it starts from the top next time */ } };
const pageName = (url: string) => { try { return new URL(url).pathname.replace(/\/$/, "").split("/").pop()?.replace(/\.\w+$/, "").replace(/[-_]+/g, " ") || "home page"; } catch { return "page"; } };

export function SendEmails({ goal, sentToday, followUps, waiting, gmail, reads, sender }: {
  goal: number; sentToday: number; followUps: string[]; waiting: string[];
  /** The connected address, or null: then each one is opened in Gmail and sent there. */
  gmail: string | null;
  /** ENQOR may look for answers in it before the follow-ups. */
  reads: boolean;
  sender: Pick<SalesSettings, "your_name" | "address">;
}) {
  const [sent, setSent] = useState(sentToday);
  const [queue, setQueue] = useState<Prepared[]>([]);
  const [pressed, setPressed] = useState<Pressed[]>([]);
  const [checked, setChecked] = useState(followUps.length === 0);
  const [editing, setEditing] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const [error, setError] = useState<{ text: string; stop: boolean; reconnect?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ended, setEnded] = useState(false);
  const [from, setFrom] = useState("");
  const [note, setNote] = useState("");

  const ids = useRef([...followUps, ...waiting]);
  const listAt = useRef<number | null>(null);
  const empty = useRef(0);
  const shownAt = useRef(0);
  const enterDown = useRef(false);
  const live = useRef(pressed);
  live.current = pressed;

  const now = queue[0] ?? null;
  const sending = pressed.filter((x) => x.act !== "skip").length;
  const left = goal - sent - sending;
  const stopped = !!error?.stop;

  useEffect(() => { listAt.current = Number(stored(PLACE)) || 0; setFrom(stored(FROM) ?? ""); }, []);

  // Whoever answered must not get a follow-up: look first. If that fails, the operator looks.
  const [looking, setLooking] = useState(reads && followUps.length > 0);
  useEffect(() => {
    if (!looking) return;
    let on = true;
    checkAnswersAction().then((r) => { if (on && r.ok) setChecked(true); }).catch(() => undefined).finally(() => { if (on) setLooking(false); });
    return () => { on = false; };
  }, [looking]);

  // Write the next few while this one is being read.
  useEffect(() => {
    if (!checked || loading || failed || ended || stopped || queue.length >= Math.min(AHEAD, left)) return;
    setLoading(true);
    const batch = ids.current.splice(0, 3);
    const q = batch.length ? `ids=${batch.join(",")}` : `from=${listAt.current ?? 0}&need=${Math.min(AHEAD, left) - queue.length}`;
    fetch(`/crm/today/emails/next?${q}`, { method: "POST" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const d = (await r.json()) as { ready: Prepared[]; next: number | null };
        if (!batch.length) { if (d.next === null) setEnded(true); else listAt.current = d.next; }
        // Several rounds with nothing to show means something is wrong. Don't read through the whole list.
        empty.current = d.ready.length || batch.length ? 0 : empty.current + 1;
        if (empty.current >= 4) { empty.current = 0; setFailed(true); }
        setQueue((old) => [...old, ...d.ready.filter((p) => !old.some((o) => o.key === p.key || o.to === p.to))]);
      })
      .catch(() => { ids.current.unshift(...batch); setFailed(true); })
      .finally(() => setLoading(false));
  }, [checked, loading, failed, ended, stopped, queue.length, left]);

  // Remember the place on the list: the first one not dealt with yet.
  useEffect(() => {
    const open = [...pressed.map((x) => x.p), ...queue].map((p) => p.at).filter((n): n is number => n !== null);
    const at = open.length ? Math.min(...open) : listAt.current;
    if (at !== null) store(PLACE, String(at));
  }, [queue, pressed]);

  useEffect(() => { shownAt.current = Date.now(); setEditing(false); setOpened(null); }, [now?.key]);

  /** Puts pressed ones back on screen, unsent. */
  const takeBack = useCallback((which: Pressed[]) => {
    if (!which.length) return;
    which.forEach((x) => clearTimeout(x.timer));
    setPressed((all) => all.filter((x) => !which.includes(x)));
    setQueue((q) => [...which.map((x) => x.p), ...q]);
  }, []);

  const deliver = useCallback(async (p: Prepared, act: Act) => {
    const gone = () => setPressed((all) => all.filter((x) => x.p !== p));
    if (act === "skip") { await skipEmailAction(p).catch(() => undefined); return gone(); }
    const r = await sendEmailAction({ id: p.id, place_id: p.place_id, kind: p.kind, to: p.to, subject: p.subject, body: p.body }, act === "send")
      .catch(() => ({ ok: false as const, text: "The connection dropped, so this one may have gone. Look in Gmail's Sent folder, then refresh this page.", then: "stop" as const, reconnect: false }));
    gone();
    if (r.ok) { setSent((n) => Math.max(n + 1, r.sentToday)); setNote(`Sent to ${p.name}.`); return; }
    setError({ text: `${p.name}: ${r.text}`, stop: r.then === "stop", reconnect: r.reconnect });
    if (r.then !== "drop") setQueue((q) => [p, ...q]);
    // Nothing else pressed goes out after a stop.
    if (r.then === "stop") takeBack(live.current.filter((x) => x.p !== p));
  }, [takeBack]);

  const press = useCallback((act: Act) => {
    if (!now || stopped || editing || Date.now() - shownAt.current < SEEN_MS) return;
    if (act !== "skip" && left <= 0) return;
    const problem = act === "send" ? emailProblem(now, sender) : null;
    if (problem) return setError({ text: problem, stop: false });
    const p = now;
    setError(null); setNote("");
    const timer = setTimeout(() => void deliver(p, act), UNDO_MS);
    setPressed((all) => [...all, { p, act, timer }]);
    setQueue((q) => q.slice(1));
  }, [now, stopped, editing, left, sender, deliver]);

  const openGmail = useCallback(() => {
    if (!now || stopped || editing || Date.now() - shownAt.current < SEEN_MS) return;
    const problem = /@(gmail|googlemail)\.com$/i.test(from) ? emailProblem(now, sender) : "Type the personal Gmail you send from, at the top right.";
    if (problem) return setError({ text: problem, stop: false });
    setError(null); setNote("");
    window.open(gmailUrl(now.to, now.subject, now.body, from), "_blank", "noopener");
    setOpened(now.key);
    shownAt.current = Date.now();
    openedInGmailAction(now).then((r) => { if (r.text) setError({ text: r.text, stop: false }); }).catch(() => undefined);
  }, [now, stopped, editing, sender, from]);

  const main = useCallback(() => (gmail ? press("send") : opened === now?.key ? press("log") : openGmail()), [gmail, press, opened, now, openGmail]);
  const undo = useCallback(() => { const last = live.current.at(-1); if (last) takeBack([last]); }, [takeBack]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || !checked) return;
      if (el.matches("input, textarea, select") || el.isContentEditable) { if (e.key === "Escape") setEditing(false); return; }
      if (e.key === "Enter") {
        // Enter on another button or link does what that says.
        if (el.closest("a, summary, button:not([data-main])")) return;
        e.preventDefault();
        // One press, one email: a key that's held down counts once, until it's let go.
        if (e.repeat || enterDown.current) return;
        enterDown.current = true;
        main();
      } else if (!e.repeat && !e.shiftKey) {
        if (e.key === "s") press("skip");
        else if (e.key === "u") undo();
        else if (e.key === "e" && now) { e.preventDefault(); setEditing(true); }
      }
    };
    const up = (e: KeyboardEvent) => { if (e.key === "Enter") enterDown.current = false; };
    const blur = () => { enterDown.current = false; };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, [checked, main, press, undo, now]);

  // Closing the tab inside the five seconds: say so. Moving on to another page: what was pressed still goes.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (live.current.length) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const deliverRef = useRef(deliver);
  deliverRef.current = deliver;
  useEffect(() => () => { for (const x of live.current) { clearTimeout(x.timer); void deliverRef.current(x.p, x.act); } }, []);

  if (!checked && looking) return <EmptyState title="Looking for answers in your Gmail…">Whoever wrote back won&apos;t get a follow-up.</EmptyState>;
  if (!checked) {
    return (
      <div className="panel grid gap-4 px-5 py-5">
        <div>
          <h2 className="h2">First, look for answers in Gmail</h2>
          <p className="mt-1 text-[14px] text-muted">{followUps.length} follow-up{followUps.length === 1 ? " is" : "s are"} due. Mark anyone who wrote back, or whose email bounced. They won&apos;t get a second one.</p>
        </div>
        <Answers />
        <div className="flex flex-wrap gap-2">
          <a href={`https://mail.google.com/mail/${gmail || from ? `?authuser=${encodeURIComponent(gmail ?? from)}` : ""}#inbox`} target="_blank" rel="noopener noreferrer" className="btn-secondary">Open Gmail</a>
          <button type="button" className="btn-primary" onClick={() => setChecked(true)}>I&apos;ve checked</button>
        </div>
      </div>
    );
  }

  const last = pressed.at(-1);
  const status = (
    <div className="mb-3.5 flex flex-wrap items-center gap-x-5 gap-y-2">
      <span className="num text-[14px] text-muted">{sent + sending} of {goal} today</span>
      <div className="min-w-[120px] flex-1"><Meter pct={((sent + sending) / goal) * 100} tone={left <= 0 ? "green" : "wait"} /></div>
      {gmail ? (
        <form action={disconnectGmailAction} className="text-[13px] text-faint">From {gmail} · <button type="submit" className="link">Disconnect</button></form>
      ) : (
        <label className="flex items-center gap-2 text-[13px] text-faint">From
          <input type="email" className="input !h-8 !w-[220px] !text-[13px]" value={from} onChange={(e) => { setFrom(e.target.value.trim()); store(FROM, e.target.value.trim()); }} placeholder="your personal Gmail" />
        </label>
      )}
    </div>
  );
  const bar = (
    <div aria-live="polite" className="mb-3 min-h-[24px] text-[14px]">
      {error ? (
        <p role="alert" className="text-negative">{error.text}{" "}
          {error.reconnect ? <a href="/crm/gmail/connect" className="link">Connect Gmail</a> : error.stop ? <button type="button" className="link" onClick={() => setError(null)}>Try again</button> : null}
        </p>
      ) : last ? (
        <p className="text-muted">{last.act === "skip" ? "Skipped" : last.act === "log" ? "Marked as sent:" : "Sending to"} {last.p.name}. <button type="button" className="link" onClick={undo}>Undo</button> <Key>U</Key></p>
      ) : note ? <p className="text-positive">{note}</p> : null}
    </div>
  );

  if (!now || (left <= 0 && !stopped)) {
    return (
      <>
        {status}{bar}
        {left <= 0 ? (
          <EmptyState title={sending ? "Sending the last one…" : "Done for today."} action={<Link href="/crm/pipeline" className="btn-secondary">See them in Pipeline</Link>}>
            {`${sent} email${sent === 1 ? "" : "s"} sent. ENQOR brings up a follow-up for whoever doesn't answer.`}
          </EmptyState>
        ) : failed ? (
          <EmptyState title="The next emails didn't load." action={<button type="button" className="btn-secondary" onClick={() => setFailed(false)}>Try again</button>} />
        ) : ended && !loading ? (
          <EmptyState title="You've been through the whole list." action={<Link href="/crm/find" className="btn-secondary">Find companies</Link>} />
        ) : (
          <EmptyState title="Writing your next email…">ENQOR is reading company websites. It takes up to half a minute.</EmptyState>
        )}
      </>
    );
  }

  const change = (patch: Partial<Prepared>) => setQueue((q) => [{ ...q[0], ...patch }, ...q.slice(1)]);
  const site = now.website ? (now.website.startsWith("http") ? now.website : `https://${now.website}`) : null;
  return (
    <>
      {status}{bar}
      <article className="panel overflow-hidden" key={now.key}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-5 py-3.5">
          <h2 className="h2">{now.name}</h2>
          <span className="flex-1 text-[13px] text-faint">{[now.kind === "followup" ? "Follow-up" : null, now.where].filter(Boolean).join(" · ")}</span>
          {now.replies ? <a className="link text-[13px]" href={now.replies} target="_blank" rel="noopener noreferrer">Look for an answer ↗</a> : null}
          {site ? <a className="link text-[13px]" href={site} target="_blank" rel="noopener noreferrer">Website ↗</a> : null}
        </div>
        <div className="grid gap-3 px-5 py-4">
          {now.notes.map((n) => <p key={n} className="text-[13px] text-warning">{n}</p>)}
          <div className="text-[13px] text-faint">To {now.to}</div>
          {editing ? (
            <>
              <input aria-label="Subject" className="input" value={now.subject} onChange={(e) => change({ subject: e.target.value })} />
              <textarea aria-label="Email" className="textarea" rows={17} autoFocus value={now.body} onChange={(e) => change({ body: e.target.value })} />
            </>
          ) : (
            <>
              <div className="text-[16px] text-ink" style={{ fontWeight: 500 }}>{now.subject}</div>
              <div className="max-w-[68ch] text-[15px] leading-6 whitespace-pre-wrap text-ink">{now.body}</div>
            </>
          )}
          {now.used.length ? (
            <details className="text-[13px] text-muted">
              <summary className="cursor-pointer text-faint">What it&apos;s based on</summary>
              <ul className="mt-1.5 grid gap-1.5">{now.used.map((f, i) => <li key={i}>“{f.quote}” <a className="link whitespace-nowrap" href={f.url} target="_blank" rel="noopener noreferrer">{pageName(f.url)} ↗</a></li>)}</ul>
            </details>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3.5">
          {editing ? <button type="button" className="btn-primary" onClick={() => setEditing(false)}>Done</button> : (
            <>
              <button type="button" data-main className="btn-primary" disabled={stopped} onKeyDown={(e) => { if (e.key === " ") e.preventDefault(); }} onClick={main}>
                {gmail ? "Send" : opened === now.key ? "I sent it" : "Open in Gmail"} <Key dark>Enter</Key>
              </button>
              {opened === now.key ? <button type="button" className="btn-secondary" onClick={() => setOpened(null)}>I didn&apos;t send it</button> : null}
              <button type="button" className="btn-secondary" disabled={stopped} onClick={() => press("skip")}>{now.kind === "followup" ? "No second email" : "Skip"} <Key>S</Key></button>
              <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>Edit <Key>E</Key></button>
            </>
          )}
        </div>
      </article>
    </>
  );
}

function Key({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return <kbd className={`ml-1 rounded-md border px-1.5 text-[11px] leading-5 ${dark ? "border-white/30 text-white/80" : "border-line bg-white text-faint"}`}>{children}</kbd>;
}
