"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { Select } from "@/components/select";
import { SubmitButton } from "@/components/submit-button";
import type { FormResult } from "../actions";
import { checkListsAction, refreshListAction, startListAction } from "../find/lists/actions";

type Option = { value: string; label: string };
const Note = ({ state }: { state: FormResult }) => (state.text ? <span role="status" className={`text-[13px] ${state.ok ? "text-positive" : "text-negative"}`}>{state.text}</span> : null);

export function AddList({ kinds, places, disabled, running }: { kinds: Option[]; places: Option[]; disabled: boolean; running: boolean }) {
  const [state, action] = useActionState<FormResult, FormData>(startListAction, {});
  const [kind, setKind] = useState(kinds[0].value);
  return (
    <form action={action} className="grid gap-4 px-5 py-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-[250px]">
          <span className="label">Type of business</span>
          <Select name="kind" options={[...kinds, { value: "word", label: "Something else…" }]} defaultValue={kind} onChange={setKind} disabled={disabled} aria-label="Type of business" />
        </div>
        {kind === "word" ? (
          <div className="w-full sm:w-[250px]">
            <label className="label" htmlFor="list-word">What do they do?</label>
            <input id="list-word" name="word" className="input" placeholder="chimney sweep" maxLength={40} autoComplete="off" disabled={disabled} required />
          </div>
        ) : null}
        <div className="w-full sm:w-[220px]">
          <span className="label">Place</span>
          <Select name="place" options={places} defaultValue="US" disabled={disabled} aria-label="Place" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {disabled ? <button type="button" className="btn-primary" disabled>Find them</button> : <SubmitButton pending="Starting…">Find them</SubmitButton>}
        {/* "Started" is old news once the list is there. */}
        {state.ok && !running ? null : <Note state={state} />}
      </div>
    </form>
  );
}

export function RefreshList({ id, label = "Refresh" }: { id: string; label?: string }) {
  const [state, action] = useActionState<FormResult, FormData>(refreshListAction, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <SubmitButton pending="Starting…" className="btn-secondary btn-sm">{label}</SubmitButton>
      {state.ok ? null : <Note state={state} />}
    </form>
  );
}

/** Asks every few seconds whether the list is done, while this page is open. The job goes on without it. */
export function WaitForList({ since }: { since: string }) {
  const [secs, setSecs] = useState<number | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    const tick = () => setSecs(Math.max(0, Math.round((Date.now() - Date.parse(since)) / 1000)));
    const look = async () => {
      if (busy.current || document.hidden) return;
      busy.current = true;
      try { await checkListsAction(); } catch { /* looks again in a moment */ } finally { busy.current = false; }
    };
    tick();
    void look();
    const a = setInterval(tick, 1000), b = setInterval(look, 8000);
    return () => { clearInterval(a); clearInterval(b); };
  }, [since]);
  return <span className="num">{secs === null ? "" : secs < 60 ? `${secs} s` : `${Math.floor(secs / 60)} min ${secs % 60} s`}</span>;
}
