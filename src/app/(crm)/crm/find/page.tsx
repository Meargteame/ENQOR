import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { listCompanies } from "@/lib/sales/data";
import { sameLead } from "@/lib/sales/contact";
import { STATES, directoryInfo } from "@/lib/sales/directory";
import { placesConfigured, readyCompanies, searchPlaces, type SiteFilter } from "@/lib/sales/places";
import { EmptyState, PageHeader, UnderlineTabs } from "@/components/ui";
import { Select } from "@/components/select";
import { FindResults } from "../_components/find-results";

export const dynamic = "force-dynamic";
// Adding reads each company's website, which can take a few seconds each.
export const maxDuration = 60;

const SITE_TABS: Array<[SiteFilter, string]> = [["any", "All"], ["with", "With a website"], ["without", "No website"]];

export default async function CrmFind({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; site?: string; state?: string }> }) {
  await requireOperator();
  const { q = "", page, site: rawSite, state: rawState = "" } = await searchParams;
  const query = q.trim().slice(0, 120);
  const site = SITE_TABS.find(([k]) => k === rawSite)?.[0] ?? "any";
  const configured = placesConfigured();
  const list = directoryInfo();
  const state = list?.states[rawState] ? rawState : "";
  const [searched, existing] = await Promise.all([
    configured && query ? searchPlaces(query, page, site) : Promise.resolve(null),
    listCompanies(),
  ]);
  // Nothing typed: open on companies worth contacting. Ones added in the last half hour stay in view as "In CRM".
  const settled = existing.filter((c) => Date.now() - Date.parse(c.created_at) > 30 * 60_000);
  const res = query || !list ? searched : readyCompanies({ state, site, from: Number(page) || 0, inCrm: settled });
  const rows = (res?.results ?? []).map((p) => ({ ...p, have: existing.find((c) => sameLead(c, p))?.id ?? null }));
  const href = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams(query ? { q: query } : state ? { state } : {});
    for (const [k, v] of Object.entries(p)) if (v && v !== "any") u.set(k, v);
    return `/crm/find${u.size ? `?${u}` : ""}`;
  };
  const from = Number(page) || 0;
  const summary = !query && res?.total !== undefined
    ? `${res.total.toLocaleString("en-US")} companies ${state ? `in ${STATES[state]} ` : ""}aren’t in your CRM yet, easiest to reach first.`
    : res?.total !== undefined
    ? `${from + 1}–${from + rows.length} of ${res.total.toLocaleString("en-US")} ${res.radius ? `within ${res.radius} miles of` : "in"} ${res.place}.`
    : `${rows.length} results.`;

  return (
    <>
      <PageHeader title="Find companies" finding="US heating and cooling companies ready to contact, with how to reach each one. Add the ones you like in one click." />
      {!configured ? (
        <div className="card max-w-[680px]">
          <h2 className="h2">The company list isn&rsquo;t on this copy yet</h2>
          <p className="mt-3 text-[14px] text-muted">Run the “HVAC company list” job on GitHub (steps in data/hvac/README.md), or add a free TomTom key as <code className="rounded bg-paper px-1">TOMTOM_API_KEY</code>. Until then, use Add a company or Import.</p>
        </div>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            {list ? (
              <form className="w-full sm:w-[220px]" key={`state-${state}-${query}`}>
                {site !== "any" ? <input type="hidden" name="site" value={site} /> : null}
                <Select name="state" defaultValue={state} submitOnChange aria-label="State" options={[{ value: "", label: "All states" }, ...Object.entries(STATES).filter(([k]) => list.states[k]).map(([k, label]) => ({ value: k, label })).sort((a, b) => a.label.localeCompare(b.label))]} />
              </form>
            ) : null}
            <form className="flex w-full max-w-[440px] gap-2 sm:w-auto sm:flex-1" role="search">
              <label htmlFor="find-q" className="sr-only">City or ZIP</label>
              <input id="find-q" name="q" defaultValue={query} className="input" placeholder={list ? "Or a city: Austin, TX" : "Austin, TX"} autoComplete="off" />
              {site !== "any" ? <input type="hidden" name="site" value={site} /> : null}
              <button className="btn-secondary">Search</button>
            </form>
            {query && list ? <Link href="/crm/find" className="link text-[14px]">Back to the full list</Link> : null}
          </div>
          {!query && !list ? (
            <EmptyState title="Try “Phoenix, AZ”.">Type a city to see its companies.</EmptyState>
          ) : res?.error ? (
            <EmptyState title="Nothing to show.">{res.error}</EmptyState>
          ) : (
            <>
              {res?.total !== undefined ? (
                <div className="mb-4">
                  <UnderlineTabs label="Website" items={SITE_TABS.map(([k, label]) => ({ href: href({ site: k }), label, active: site === k }))} />
                </div>
              ) : null}
              {rows.length ? (
                <FindResults rows={rows} more={res?.next ? href({ site, page: res.next }) : null} summary={summary} />
              ) : (
                <EmptyState title={query ? "No results." : "You’ve reached the end."}>{query ? "Try another city or wording." : "Pick another state, or go back to the start of the list."}</EmptyState>
              )}
            </>
          )}
          <p className="mt-3 text-[13px] text-faint">
            Emails, forms and pictures come from each company&rsquo;s own website. {list ? `Company list: Overture Maps Foundation, ${list.release}, including data from Meta, Microsoft and Foursquare. ` : ""}Check details before you use them.
          </p>
        </>
      )}
    </>
  );
}
