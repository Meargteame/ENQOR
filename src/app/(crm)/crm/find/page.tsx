import { requireOperator } from "@/lib/ops";
import { listCompanies } from "@/lib/sales/data";
import { sameLead } from "@/lib/sales/contact";
import { directoryInfo } from "@/lib/sales/directory";
import { placesConfigured, searchPlaces, type SiteFilter } from "@/lib/sales/places";
import { EmptyState, PageHeader, UnderlineTabs } from "@/components/ui";
import { FindResults } from "../_components/find-results";

export const dynamic = "force-dynamic";
// Adding reads each company's website, which can take a few seconds each.
export const maxDuration = 60;

const SITE_TABS: Array<[SiteFilter, string]> = [["any", "All"], ["with", "With a website"], ["without", "No website"]];

export default async function CrmFind({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; site?: string }> }) {
  await requireOperator();
  const { q = "", page, site: rawSite } = await searchParams;
  const query = q.trim().slice(0, 120);
  const site = SITE_TABS.find(([k]) => k === rawSite)?.[0] ?? "any";
  const configured = placesConfigured();
  const list = directoryInfo();
  const [res, existing] = await Promise.all([
    configured && query ? searchPlaces(query, page, site) : Promise.resolve(null),
    listCompanies(),
  ]);
  const rows = (res?.results ?? []).map((p) => ({ ...p, have: existing.find((c) => sameLead(c, p))?.id ?? null }));
  const href = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams({ q: query });
    for (const [k, v] of Object.entries(p)) if (v && v !== "any") u.set(k, v);
    return `/crm/find?${u}`;
  };
  const from = Number(page) || 0;
  const summary = res?.total !== undefined
    ? `${from + 1}–${from + rows.length} of ${res.total.toLocaleString("en-US")} ${res.radius ? `within ${res.radius} miles of` : "in"} ${res.place}.`
    : `${rows.length} results.`;

  return (
    <>
      <PageHeader title="Find companies" finding="Type a US city to see its heating and cooling companies, with how to reach each one. Add the ones you like in one click." />
      {!configured ? (
        <div className="card max-w-[680px]">
          <h2 className="h2">The company list isn&rsquo;t on this copy yet</h2>
          <p className="mt-3 text-[14px] text-muted">Run the “HVAC company list” job on GitHub (steps in data/hvac/README.md), or add a free TomTom key as <code className="rounded bg-paper px-1">TOMTOM_API_KEY</code>. Until then, use Add a company or Import.</p>
        </div>
      ) : (
        <>
          <form className="mb-5 flex max-w-[640px] gap-2" role="search">
            <label htmlFor="find-q" className="sr-only">City and state</label>
            <input id="find-q" name="q" defaultValue={query} className="input" placeholder="Austin, TX" autoComplete="off" />
            {site !== "any" ? <input type="hidden" name="site" value={site} /> : null}
            <button className="btn-primary">Search</button>
          </form>
          {!query ? (
            <EmptyState title="Try “Phoenix, AZ”.">{list ? `${list.total.toLocaleString("en-US")} US heating and cooling companies are on the list. ` : ""}A city, a ZIP code or a whole state works.</EmptyState>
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
                <EmptyState title="No results.">Try another city or wording.</EmptyState>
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
