"use client";
import { useEffect, useState, useTransition } from "react";
import { answeredAction, findContactedAction, type Contacted } from "../send-email";

const WHAT = { replied: "They replied", no: "They said no", bounced: "It bounced" } as const;
const DONE = { replied: "is under Due today.", no: "won't be emailed again.", bounced: "moved to Lost." } as const;

/** Someone wrote back: type their name, say what came. Follow-ups stop for them at once. */
export function Answers() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Contacted[]>([]);
  const [said, setSaid] = useState("");
  const [busy, start] = useTransition();

  useEffect(() => {
    let on = true;
    const t = setTimeout(async () => { const r = q.trim().length > 1 ? await findContactedAction(q).catch(() => []) : []; if (on) setRows(r); }, 250);
    return () => { on = false; clearTimeout(t); };
  }, [q]);

  const mark = (c: Contacted, what: keyof typeof WHAT) => {
    if (what === "no" && !window.confirm(`${c.name} said no? ENQOR will never email them again. This can't be undone.`)) return;
    start(async () => { await answeredAction(c.id, what); setSaid(`${c.name} ${DONE[what]}`); setQ(""); setRows([]); });
  };

  return (
    <div className="grid gap-2">
      <label className="text-[14px] text-ink" htmlFor="who-answered" style={{ fontWeight: 500 }}>Did someone write back?</label>
      <input id="who-answered" type="search" className="input sm:max-w-[360px]" value={q} onChange={(e) => { setQ(e.target.value); setSaid(""); }} placeholder="Company, owner or email" autoComplete="off" />
      {said ? <p role="status" className="text-[13px] text-positive" style={{ fontWeight: 500 }}>{said}</p> : null}
      {rows.length ? (
        <ul className="divide-y divide-line rounded-[10px] border border-line">
          {rows.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
              <span className="min-w-[180px] flex-1 text-[14px]"><span className="text-ink" style={{ fontWeight: 500 }}>{c.name}</span> <span className="text-faint">{[c.where, c.email].filter(Boolean).join(" · ")}</span></span>
              {(Object.keys(WHAT) as Array<keyof typeof WHAT>).map((k) => <button key={k} type="button" disabled={busy} className="btn-secondary btn-sm" onClick={() => mark(c, k)}>{WHAT[k]}</button>)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
