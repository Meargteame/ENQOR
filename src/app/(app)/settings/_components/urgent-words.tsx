"use client";
import { useState } from "react";
import { cleanKeywords, matchEmergency } from "@/lib/workflows/rules";

/**
 * Urgent words: chips you can add and remove, and a box to test a message against them.
 * Posts the list as JSON in `keywords`.
 */
export function UrgentWords({ initial, defaults, disabled = false }: { initial: string[]; defaults: string[]; disabled?: boolean }) {
  const [words, setWords] = useState(initial);
  const [draft, setDraft] = useState("");
  const [test, setTest] = useState("Hi, our furnace stopped and there's no heat upstairs");
  const hit = matchEmergency(test, words);
  const add = () => {
    const parts = draft.split(",").map((w) => w.trim()).filter(Boolean);
    if (!parts.length) return;
    setWords((w) => cleanKeywords([...w, ...parts]));
    setDraft("");
  };
  const highlighted = (() => {
    if (!hit) return test;
    const i = test.toLowerCase().indexOf(hit.toLowerCase());
    return (
      <>
        {test.slice(0, i)}
        <mark className="rounded-[4px] bg-negative-bg px-0.5 text-negative">{test.slice(i, i + hit.length)}</mark>
        {test.slice(i + hit.length)}
      </>
    );
  })();
  const missingDefaults = defaults.filter((d) => !words.includes(d));

  return (
    <div className="grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <input type="hidden" name="keywords" value={JSON.stringify(words)} />
      <div className="p-5">
        <div className="mb-3 text-[13px] text-faint">
          <span className="num text-ink">{words.length}</span> words · a message containing any of them is treated as urgent
        </div>
        <ul className="flex flex-wrap gap-1.5" aria-label="Urgent words">
          {words.map((w) => (
            <li key={w} className="inline-flex h-8 items-center gap-1 rounded-full bg-negative-bg pr-1 pl-3 text-[13px] text-negative">
              {w}
              <button
                type="button"
                disabled={disabled}
                onClick={() => setWords((x) => x.filter((y) => y !== w))}
                aria-label={`Remove “${w}”`}
                className="grid h-6 w-6 place-items-center rounded-full hover:bg-white/70"
              >
                <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                  <path d="m4 4 8 8M12 4l-8 8" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex gap-2">
          <input
            value={draft}
            disabled={disabled}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            placeholder="Add a word or phrase, e.g. water leak"
            aria-label="New urgent word"
            maxLength={40}
            className="input"
          />
          <button type="button" onClick={add} disabled={disabled || !draft.trim()} className="btn-secondary flex-none disabled:opacity-40">
            Add
          </button>
        </div>
        {missingDefaults.length ? (
          <button type="button" onClick={() => setWords((w) => cleanKeywords([...w, ...missingDefaults]))} className="mt-3 text-[13px] text-muted underline-offset-2 hover:text-ink hover:underline">
            Restore {missingDefaults.length} default {missingDefaults.length === 1 ? "word" : "words"}
          </button>
        ) : null}
      </div>

      <div className="border-t border-line bg-paper/60 p-5 md:border-t-0 md:border-l">
        <label htmlFor="urgent-test" className="mb-2 block text-[13px] text-faint">
          Test a message
        </label>
        <textarea id="urgent-test" value={test} onChange={(e) => setTest(e.target.value)} rows={3} className="input min-h-[84px] py-2 leading-6" />
        <div className="mt-3 rounded-[12px] bg-white px-3.5 py-3 shadow-[0_0_0_1px_var(--color-line)]">
          <div className="mb-1.5 flex items-center gap-2">
            {hit ? (
              <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-negative-bg px-2.5 text-[12px] text-negative" style={{ fontWeight: 500 }}>
                <span className="h-1.5 w-1.5 rounded-full bg-negative" aria-hidden />
                Urgent · 10-minute target
              </span>
            ) : (
              <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-raised px-2.5 text-[12px] text-muted" style={{ fontWeight: 500 }}>
                <span className="h-1.5 w-1.5 rounded-full bg-control" aria-hidden />
                Normal
              </span>
            )}
            {hit ? <span className="text-[12px] text-faint">matched “{hit}”</span> : null}
          </div>
          <p className="text-[14px] leading-6 text-ink">{highlighted}</p>
        </div>
      </div>
    </div>
  );
}
