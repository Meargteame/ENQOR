import Link from "next/link";
import { SubmitButton } from "@/components/submit-button";
import { Badge, PageHeader } from "@/components/ui";
import { requireOperator } from "@/lib/ops";
import { STATES, directoryInfo } from "@/lib/sales/directory";
import { KIND_OPTIONS, RUNS_A_DAY, allLists, listTitle, listsReady, placeLabel, type CompanyList } from "@/lib/sales/lists";
import { AddList, RefreshList, WaitForList } from "../../_components/lists-client";
import { dropListAction, keepListAction } from "./actions";

export const dynamic = "force-dynamic";
// Fetching a finished list and saving it can take a while for a big one.
export const maxDuration = 60;

const n = (x: number) => x.toLocaleString("en-US");
const pct = (x: number, of: number) => `${of ? Math.round((100 * x) / of) : 0}%`;
const day = (release = "") => new Date(`${release.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const nice = (category: string) => (category ? category.replace(/_/g, " ") : "no category given");

function Drop({ id, children, confirm }: { id: string; children: React.ReactNode; confirm?: string }) {
  return (
    <form action={dropListAction}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton pending="Removing…" className="btn-danger btn-sm" confirm={confirm}>{children}</SubmitButton>
    </form>
  );
}

/** What was found, before it's kept: how many, how many can be reached, and what they really are. */
function Found({ l, old }: { l: CompanyList; old?: CompanyList }) {
  const total = l.total ?? 0;
  const tiles: Array<[string, number, string]> = [
    ["Companies", total, old ? `${n(old.total ?? 0)} in the one you have` : placeLabel(l.place)],
    ["Phone", l.counts?.phone ?? 0, pct(l.counts?.phone ?? 0, total)],
    ["Website", l.counts?.website ?? 0, pct(l.counts?.website ?? 0, total)],
    ["Email listed", l.counts?.email ?? 0, `${pct(l.counts?.email ?? 0, total)}, more on their websites`],
  ];
  return (
    <section className="panel overflow-hidden" aria-label={`Found: ${listTitle(l)}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <h2 className="h2">{old ? `Newer copy of ${listTitle(l)}` : `Found: ${listTitle(l)}`}</h2>
        <Badge tone="info">Not kept yet</Badge>
      </div>
      <div className="grid grid-cols-2 gap-3 px-5 lg:grid-cols-4">
        {tiles.map(([label, value, hint], i) => (
          <div key={label} className={`tile !min-h-0 ${i ? "tile-calm" : "tile-new"}`}>
            <span className="text-[13px] text-ink">{label}</span>
            <span className="num mt-2 text-[24px] leading-none tracking-[-0.02em] text-ink" style={{ fontWeight: 500 }}>{n(value)}</span>
            <span className="mt-1.5 text-[12px] text-muted">{hint}</span>
          </div>
        ))}
      </div>
      {total < 50 ? <p className="mx-5 mt-4 rounded-lg bg-warning-bg px-4 py-3 text-[14px] text-warning">Only {n(total)} found. A wider place{l.kind === "word" ? " or another word for the same business" : ""} may find more.</p> : null}
      <div className="grid gap-5 px-5 py-4 text-[14px] sm:grid-cols-2">
        <div>
          <h3 className="label">What they are</h3>
          <ul className="grid gap-1">{(l.made_of ?? []).map(([k, count]) => <li key={k} className="flex justify-between gap-4"><span className="text-ink">{nice(k)}</span><span className="num text-muted">{n(count)}</span></li>)}</ul>
        </div>
        <div>
          <h3 className="label">Some of them</h3>
          <ul className="grid gap-1">{(l.sample ?? []).map((s, i) => <li key={i} className="truncate"><span className="text-ink">{s.name}</span> <span className="text-faint">{s.city}</span></li>)}</ul>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-paper/60 px-5 py-3">
        <form action={keepListAction}>
          <input type="hidden" name="id" value={l.id} />
          <SubmitButton pending="Saving…" className="btn-primary btn-sm">{old ? "Use the newer copy" : "Keep this list"}</SubmitButton>
        </form>
        <Drop id={l.id}>Throw it away</Drop>
        <span className="w-full text-[13px] text-muted sm:w-auto sm:flex-1">Keeping it adds nobody to your CRM. You still pick who to add.</span>
      </div>
    </section>
  );
}

export default async function CrmLists() {
  await requireOperator();
  const ready = listsReady();
  let broken = false;
  const lists = await allLists().catch(() => { broken = true; return [] as CompanyList[]; });
  const of = (s: CompanyList["status"]) => lists.filter((l) => l.status === s);
  const kept = of("kept"), running = of("running");
  const own = directoryInfo();

  return (
    <>
      <PageHeader crumb={<Link href="/crm/find" className="link">Find companies</Link>} title="Your lists" finding="Add a whole list of companies in the US by type of business. You see what’s in it before you keep it." />
      <div className="grid gap-5">
        {broken ? <p className="rounded-lg bg-negative-bg px-4 py-3 text-[14px] text-negative" role="alert">Your lists couldn&rsquo;t be read just now. Try again in a minute.</p> : null}
        {!ready ? (
          <section className="card max-w-[760px]">
            <h2 className="h2">One thing to set up first</h2>
            <p className="mt-2 text-[14px] text-muted">Lists are made by a free job on your GitHub. The app needs a key that can only start and read jobs in that repository.</p>
            <ol className="mt-3 grid list-decimal gap-1.5 pl-5 text-[14px] text-ink">
              <li>On GitHub, open <b>Settings → Developer settings → Personal access tokens → Fine-grained tokens</b> and press <b>Generate new token</b>.</li>
              <li>Under <b>Repository access</b>, pick <b>Only select repositories</b> and choose ENQOR.</li>
              <li>Under <b>Permissions</b>, set <b>Actions</b> to <b>Read and write</b>. Leave the rest alone.</li>
              <li>In Vercel, add it to ENQOR&rsquo;s environment variables as <code className="rounded bg-paper px-1">GITHUB_LISTS_TOKEN</code>, for Production, then redeploy.</li>
            </ol>
          </section>
        ) : null}

        <section className="panel" aria-label="Add a list">
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line px-5 py-4">
            <h2 className="h2">Add a list</h2>
            <span className="text-[13px] text-faint">Free. About a minute each, up to {RUNS_A_DAY} a day</span>
          </div>
          <AddList kinds={KIND_OPTIONS} places={[{ value: "US", label: "All of the US" }, ...Object.entries(STATES).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))]} disabled={!ready || running.length > 0} running={running.length > 0} />
        </section>

        {running.map((l) => (
          <section key={l.id} className="panel flex flex-wrap items-center gap-3 px-5 py-4 text-[14px]" aria-live="polite">
            <span className="h-2 w-2 flex-none rounded-full bg-lime motion-safe:animate-pulse" aria-hidden />
            <span className="flex-1 text-ink">Looking for {listTitle(l)}. You can leave this page, it carries on.</span>
            <span className="text-faint"><WaitForList since={l.created_at} /></span>
            <Drop id={l.id}>Stop waiting</Drop>
          </section>
        ))}
        {of("failed").map((l) => (
          <section key={l.id} className="panel flex flex-wrap items-center gap-3 px-5 py-4 text-[14px]">
            <Badge tone="negative">No list</Badge>
            <span className="min-w-[220px] flex-1 text-ink"><b style={{ fontWeight: 500 }}>{listTitle(l)}.</b> {l.why}</span>
            {ready ? <RefreshList id={l.id} label="Try again" /> : null}
            <Drop id={l.id}>Remove</Drop>
          </section>
        ))}
        {of("found").map((l) => <Found key={l.id} l={l} old={kept.find((k) => k.id === l.replaces)} />)}

        <section className="panel overflow-hidden" aria-label="Lists you have">
          <div className="border-b border-line px-5 py-4"><h2 className="h2">Lists you have</h2></div>
          <ul>
            {own ? (
              <li className="flex flex-wrap items-center gap-3 px-5 py-4 text-[14px]">
                <span className="min-w-[220px] flex-1"><Link href="/crm/find" className="link text-ink">Heating and cooling, US</Link><span className="block text-[13px] text-faint">{n(own.total)} companies · from {day(own.release)} · comes with the app</span></span>
              </li>
            ) : null}
            {kept.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-4 text-[14px]">
                <span className="min-w-[220px] flex-1">
                  <Link href={`/crm/find?list=${l.id}`} className="link text-ink">{listTitle(l)}</Link>
                  <span className="block text-[13px] text-faint">{n(l.total ?? 0)} companies · {pct(l.counts?.phone ?? 0, l.total ?? 0)} with a phone · from {day(l.release)}</span>
                </span>
                {ready && !running.length ? <RefreshList id={l.id} /> : null}
                <Drop id={l.id} confirm={`Remove ${listTitle(l)}? Companies you already added to your CRM stay there.`}>Remove</Drop>
              </li>
            ))}
          </ul>
        </section>
        <p className="text-[13px] text-faint">From Overture Maps Foundation, free to store and use, with data from Meta, Microsoft and Foursquare. A new release comes out about once a month, and Refresh picks it up. National chains, home addresses and personal-looking emails are left out.</p>
      </div>
    </>
  );
}
