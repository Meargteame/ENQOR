import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { listCompanies } from "@/lib/sales/data";
import { sameLead } from "@/lib/sales/contact";
import { HAS, SIZES, SORTS, browse, cityOptions, stateOptions, type Browse, type Has, type PlaceOption } from "@/lib/sales/browse";
import { directoryInfo } from "@/lib/sales/directory";
import { placesConfigured, searchPlaces } from "@/lib/sales/places";
import { EmptyState, PageHeader } from "@/components/ui";
import { CountTiles, FilterMenu, type Params } from "../_components/find-filters";
import { FindResults } from "../_components/find-results";

export const dynamic = "force-dynamic";
// Adding reads each company's website, which can take a few seconds each.
export const maxDuration = 60;

const PATH = "/crm/find";
const num = (x: number) => x.toLocaleString("en-US");
const SORT_LABEL = { reach: "Easiest to reach", name: "Name, A to Z", near: "Nearest" } as const;
const withCounts = (all: string, options: PlaceOption[]) => [{ value: "", label: all }, ...options.map((o) => ({ value: o.value, label: `${o.label} (${num(o.count)})` }))];

export default async function CrmFind({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireOperator();
  const raw = await searchParams;
  const get = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string).trim() : "");
  const list = directoryInfo();
  const q = get("q").slice(0, 120);
  const city = !q && list?.cities[get("city")] ? get("city") : "";
  const state = q ? "" : city ? city.split("|")[1] : list?.states[get("state")] ? get("state") : "";
  const has = get("has").split(",").filter((h): h is Has => (HAS as readonly string[]).includes(h));
  const sort = SORTS.find((s) => s === get("sort") && (s !== "near" || q)) ?? "reach";
  const size = SIZES.find((s) => String(s) === get("show")) ?? SIZES[0];
  const showKnown = get("crm") === "1";
  const page = get("page");

  const existing = await listCompanies();
  // Ones added in the last half hour stay in view as "In CRM", so the list doesn't shift under you.
  const settled = existing.filter((c) => Date.now() - Date.parse(c.created_at) > 30 * 60_000);
  let res: Browse | null = null;
  if (list) res = await browse({ q, state, city, has, sort, size, from: Number(page) || 0, inCrm: settled, showKnown });
  else if (placesConfigured() && q) {
    const r = await searchPlaces(q, page);
    res = { results: r.results, next: r.next, total: r.results.length, counts: null, hidden: 0, where: "found", error: r.error };
  }
  const rows = (res?.results ?? []).map((p) => ({ ...p, have: existing.find((c) => sameLead(c, p))?.id ?? null }));

  const now: Params = { q, state: city ? "" : state, city, has: has.join(","), sort: sort === "reach" ? "" : sort, show: size === SIZES[0] ? "" : String(size), crm: showKnown ? "1" : "" };
  const href = (change: Params) => {
    const u = new URLSearchParams(Object.entries({ ...now, ...change }).filter((e): e is [string, string] => !!e[1]));
    return `${PATH}${u.size ? `?${u}` : ""}`;
  };
  const keep = (...drop: string[]): Params => Object.fromEntries(Object.entries(now).filter(([k]) => !drop.includes(k)));
  const filtered = !!(q || state || has.length || showKnown || sort !== "reach");

  return (
    <>
      <PageHeader title="Find companies" finding="US heating and cooling companies ready to contact, with how to reach each one. Add the ones you like in one click." />
      {!placesConfigured() ? (
        <div className="card max-w-[680px]">
          <h2 className="h2">The company list isn&rsquo;t on this copy yet</h2>
          <p className="mt-3 text-[14px] text-muted">Run the “HVAC company list” job on GitHub (steps in data/hvac/README.md), or add a free TomTom key as <code className="rounded bg-paper px-1">TOMTOM_API_KEY</code>. Until then, use Add a company or Import.</p>
        </div>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 items-end gap-3 lg:grid-cols-[180px_220px_minmax(0,1fr)_170px_110px]">
            {list ? (
              <>
                <FilterMenu name="state" label="State" value={state} keep={keep("q", "state", "city")} options={withCounts("All states", stateOptions())} />
                <FilterMenu name="city" label="City" value={city} keep={{ ...keep("q", "city"), state }} options={withCounts(state ? "All cities" : "Biggest cities", cityOptions(state || undefined, city || undefined))} />
              </>
            ) : null}
            <form className="col-span-2 lg:col-span-1" role="search">
              <label htmlFor="find-q" className="label">Search near a place</label>
              {Object.entries(keep("q", "state", "city")).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
              <span className="flex gap-2">
                <input id="find-q" name="q" defaultValue={q} key={q} className="input" placeholder="City, ZIP or area code" autoComplete="off" />
                <button className="btn-secondary">Search</button>
              </span>
            </form>
            {list ? (
              <>
                <FilterMenu name="sort" label="Order" value={sort === "reach" ? "" : sort} keep={keep("sort")} options={SORTS.filter((s) => s !== "near" || (q && !/^\d{3}$/.test(q))).map((s) => ({ value: s === "reach" ? "" : s, label: SORT_LABEL[s] }))} />
                <FilterMenu name="show" label="Show" value={size === SIZES[0] ? "" : String(size)} keep={keep("show")} options={SIZES.map((s) => ({ value: s === SIZES[0] ? "" : String(s), label: String(s) }))} />
              </>
            ) : null}
          </div>
          {res?.counts ? <CountTiles counts={res.counts} has={has} href={(h) => href({ has: h.join(",") })} /> : null}
          {!res ? (
            <EmptyState title="Try “Phoenix, AZ”.">Type a city to see its companies.</EmptyState>
          ) : res.error ? (
            <EmptyState title="Nothing to show.">{res.error}</EmptyState>
          ) : rows.length ? (
            <FindResults
              key={href({ page })}
              rows={rows}
              size={size}
              more={res.next ? href({ page: res.next }) : null}
              summary={`${num(res.total)} ${res.total === 1 ? "company" : "companies"} ${res.where}${has.length ? " with what you picked" : ""}.`}
            />
          ) : (
            <EmptyState title={page ? "You’ve reached the end." : "No companies match."}>{page ? "Go back to the start, or change a filter." : "Take off a filter, or pick another place."}</EmptyState>
          )}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {page ? <Link href={href({})} className="link">Back to the start</Link> : null}
            {filtered ? <Link href={PATH} className="link">Clear all filters</Link> : null}
            {res && (res.hidden || showKnown) ? <Link href={href({ crm: showKnown ? "" : "1" })} className="link">{showKnown ? "Leave out ones in my CRM" : `Show the ${num(res.hidden)} already in my CRM too`}</Link> : null}
          </div>
          <p className="mt-3 text-[13px] text-faint">
            Counts are what the list holds. Many companies show an email, form or picture only on their own website, which is read as you look. {list ? `Company list: Overture Maps Foundation, ${list.release}, including data from Meta, Microsoft and Foursquare. ` : ""}Check details before you use them.
          </p>
        </>
      )}
    </>
  );
}
