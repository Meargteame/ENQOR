"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Select } from "@/components/select";
import { fmtPhone } from "@/components/ui";
import { CHUNK, FIELDS, MAX_BYTES, MAX_ROWS, decodeFile, guessColumns, isSpreadsheetBinary, parseTable, readRows, type FieldKey, type ImportRow, type Mapping } from "@/lib/customer-import-rules";
import { finishImportAction, importChunkAction, startImportAction } from "./actions";

type File_ = { name: string; header: string[]; lines: string[][]; key: number };
type Run = { id: string; rows: ImportRow[]; next: number; consent: boolean };
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
const n = (x: number) => x.toLocaleString("en-US");
const s = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;

export function Importer() {
  const router = useRouter();
  const [file, setFile] = useState<File_ | null>(null);
  const [map, setMap] = useState<Mapping>({});
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ added: number; updated: number; total: number } | null>(null);
  const read = useMemo(() => (file ? readRows(file.lines, map) : null), [file, map]);
  const agreed = read?.rows.filter((r) => r.textOk && r.phone).length ?? 0;

  async function pick(f: File | undefined) {
    if (!f) return;
    setError(null);
    setDone(null);
    setRun(null);
    setFile(null);
    setConsent(false);
    if (f.size > MAX_BYTES) return setError("That file is over 10 MB. Split it into smaller files.");
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (isSpreadsheetBinary(bytes)) return setError("That’s an Excel or PDF file. In Excel or Google Sheets choose Save as or Download, pick CSV, and use that file.");
    const [header, ...lines] = parseTable(decodeFile(bytes));
    if (!header || !lines.length) return setError("That file is empty. It needs a row of column names and at least one customer.");
    if (lines.length > MAX_ROWS) return setError(`That file has ${n(lines.length)} rows. Split it into files of up to ${n(MAX_ROWS)}.`);
    setMap(guessColumns(header));
    setFile({ name: f.name, header, lines, key: Date.now() });
  }

  async function go(from: Run | null) {
    if (!file || !read) return;
    setBusy(true);
    setError(null);
    let job = from;
    try {
      if (!job) {
        const r = await startImportAction(file.name, read.rows.length);
        if (!r.ok) return setError(r.error);
        job = { id: r.id, rows: read.rows, next: 0, consent: consent && agreed > 0 };
      }
      setRun(job);
      while (job.next < job.rows.length) {
        const r = await importChunkAction(job.id, job.rows.slice(job.next, job.next + CHUNK), job.consent);
        if (!r.ok) return setError(r.error);
        job = { ...job, next: Math.min(job.next + CHUNK, job.rows.length) };
        setRun(job);
      }
      const end = await finishImportAction(job.id);
      if (!end.ok) return setError(end.error);
      setDone({ added: end.added, updated: end.updated, total: job.rows.length });
      setFile(null);
      setRun(null);
      router.refresh();
    } catch {
      setError("The connection dropped.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const same = done.total - done.added - done.updated;
    return (
      <section className="panel px-5 py-5" role="status">
        <h2 className="h2">{s(done.added, "customer")} added</h2>
        <p className="mt-1 text-[15px] text-muted">
          {[done.updated ? `${s(done.updated, "customer")} you already had got missing details filled in.` : null, same > 0 ? `${s(same, "customer")} ${same === 1 ? "was" : "were"} already up to date.` : null].filter(Boolean).join(" ") || "When one of them calls or texts, their record is already here."}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/customers" className="btn-primary btn-sm">See customers</Link>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setDone(null)}>Import another file</button>
        </div>
      </section>
    );
  }

  const locked = busy || Boolean(run);
  return (
    <section className="panel" aria-label="Import a file">
      <div className="px-5 py-5">
        <h2 className="h2">Your file</h2>
        <p className="mt-1 mb-4 text-[14px] text-muted">In the other tool, export your customers or clients as CSV. The first row should be the column names.</p>
        <input id="imp-file" type="file" accept=".csv,.txt,.tsv,text/csv" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} className="peer sr-only" />
        <div className="flex flex-wrap items-center gap-3 rounded-[10px] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-data">
          <label htmlFor="imp-file" className={`${file ? "btn-secondary" : "btn-primary"} btn-sm ${busy ? "pointer-events-none opacity-50" : "cursor-pointer"}`}>{file ? "Choose another file" : "Choose CSV file"}</label>
          {file ? <span className="min-w-0 truncate text-[14px] text-ink">{file.name}</span> : null}
        </div>
        {error && !run ? <p role="alert" className="mt-3 text-[14px] text-negative">{error}</p> : null}
      </div>

      {file && read ? (
        <>
          <fieldset disabled={locked} className="border-t border-line px-5 py-5">
            <legend className="sr-only">Columns</legend>
            <h2 className="h2">Check the columns</h2>
            <p className="mt-1 mb-4 text-[14px] text-muted">We matched these by name. Change any that are wrong.</p>
            <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {FIELDS.map((f) => (
                <div key={`${file.key}-${f.key}`}>
                  <label htmlFor={`m-${f.key}`} className="label">{f.label}</label>
                  <Select
                    id={`m-${f.key}`}
                    name={f.key}
                    disabled={locked}
                    defaultValue={map[f.key] === undefined ? "" : String(map[f.key])}
                    options={[{ value: "", label: "Not in this file" }, ...file.header.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))]}
                    onChange={(v) => setMap((m) => { const next = { ...m }; if (v === "") delete next[f.key as FieldKey]; else next[f.key as FieldKey] = Number(v); return next; })}
                  />
                </div>
              ))}
            </div>
          </fieldset>

          <div className="border-t border-line">
            <h2 className="h2 px-5 pt-5">{s(read.rows.length, "customer")} found</h2>
            <p className="mt-1 px-5 pb-4 text-[14px] text-muted">
              {[
                read.repeats ? `${s(read.repeats, "repeated row")} combined.` : null,
                read.skipped ? `${s(read.skipped, "row")} left out: no phone, email, or name with an address.` : null,
                read.badPhones ? `${s(read.badPhones, "row")} without a working US or Canadian number; what was there goes in the notes.` : null,
                read.noContact ? `${s(read.noContact, "customer")} without a phone or email.` : null,
              ].filter(Boolean).join(" ") || "Every row can be used."}
            </p>
            {read.rows.length ? (
              <div className="overflow-x-auto border-t border-rule">
                <table className="w-full min-w-[640px] text-left text-[14px]">
                  <thead>
                    <tr className="text-[13px] text-faint [&>th]:font-normal"><th scope="col" className="px-5 py-2.5">Name</th><th scope="col" className="px-3 py-2.5">Phone</th><th scope="col" className="px-3 py-2.5">Email</th><th scope="col" className="px-3 py-2.5">Address</th><th scope="col" className="px-5 py-2.5">Last service</th></tr>
                  </thead>
                  <tbody className="divide-y divide-rule border-t border-rule">
                    {read.rows.slice(0, 5).map((r, i) => (
                      <tr key={i} className="[&>td]:max-w-[220px] [&>td]:truncate">
                        <td className="px-5 py-2.5 text-ink">{r.name ?? "—"}</td><td className="num px-3 py-2.5 text-ink">{r.phone ? fmtPhone(r.phone) : "—"}</td><td className="px-3 py-2.5 text-muted">{r.email ?? "—"}</td><td className="px-3 py-2.5 text-muted">{r.address ?? "—"}</td><td className="num px-5 py-2.5 text-muted">{r.lastService ? day(r.lastService) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>

          <div className="space-y-4 rounded-b-[inherit] border-t border-line bg-paper px-5 py-5">
            {agreed ? (
              <label className="flex cursor-pointer items-start gap-2.5 text-[14px] text-ink">
                <input type="checkbox" checked={consent} disabled={locked} onChange={(e) => setConsent(e.target.checked)} className="mt-1 h-4 w-4 flex-none accent-black" />
                <span>The {s(agreed, "customer")} marked yes agreed to marketing texts from us, and we can show it. <span className="text-muted">Leave this off if you’re not sure. They’re still imported.</span></span>
              </label>
            ) : null}
            {run ? (
              <div role="status">
                <progress max={run.rows.length} value={run.next} className="h-2 w-full accent-[var(--color-data)]" aria-label="Import progress" />
                <p className="num mt-1 text-[14px] text-muted">{n(run.next)} of {n(run.rows.length)}{busy ? ". Keep this page open." : ""}</p>
                {error ? <p role="alert" className="mt-1 text-[14px] text-negative">{error} Nothing is lost: carry on from here.</p> : null}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={busy || !read.rows.length} onClick={() => void go(run)}>
                {busy ? "Importing…" : run ? "Carry on" : `Import ${s(read.rows.length, "customer")}`}
              </button>
              {busy ? null : <button type="button" className="btn-secondary" onClick={() => { setFile(null); setRun(null); setError(null); }}>Cancel</button>}
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
