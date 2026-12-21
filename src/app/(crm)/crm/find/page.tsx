import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { listCompanies } from "@/lib/sales/data";
import { placesConfigured, searchPlaces } from "@/lib/sales/places";
import { EmptyState, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { addAllPlacesAction, addPlaceAction } from "../actions";
import { PhoneLinks } from "../_components/bits";

export const dynamic = "force-dynamic";
// Adding looks up each company's email on its website, which can take a few seconds each.
export const maxDuration = 60;

export default async function CrmFind({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireOperator();
  const { q = "", page } = await searchParams;
  const query = q.trim().slice(0, 120);
  const configured = placesConfigured();
  const [res, existing] = await Promise.all([
    configured && query ? searchPlaces(query, page) : Promise.resolve(null),
    listCompanies(),
  ]);
  const byPlace = new Map(existing.filter((c) => c.place_id).map((c) => [c.place_id!, c.id]));
  const byName = new Map(existing.map((c) => [c.name.trim().toLowerCase(), c.id]));
  const fresh = (res?.results ?? []).filter((p) => !byPlace.has(p.place_id) && !byName.has(p.name.trim().toLowerCase()));
  const withSite = fresh.filter((p) => p.website);

  return (
    <>
      <PageHeader title="Find companies" finding="Search US businesses by type and city, like “HVAC in Phoenix, AZ”, and add them to your CRM in one click." />
      {!configured ? (
        <div className="card max-w-[680px]">
          <h2 className="h2">Connect TomTom (free, no card)</h2>
          <ol className="mt-3 grid list-decimal gap-1.5 pl-5 text-[14px] text-muted">
            <li>Sign up at <a className="link" href="https://developer.tomtom.com" target="_blank" rel="noopener noreferrer">developer.tomtom.com</a> (free plan: 2,500 searches a day).</li>
            <li>Open your dashboard → <b className="text-ink">Keys</b> → copy the API key.</li>
            <li>In Vercel → Settings → Environment Variables add <code className="rounded bg-paper px-1">TOMTOM_API_KEY</code>, then redeploy.</li>
          </ol>
          <p className="mt-3 text-[13px] text-faint">Until then, find companies on Google Maps by hand and use Add a company or Import.</p>
        </div>
      ) : (
        <>
          <form className="mb-5 flex max-w-[640px] gap-2" role="search">
            <label htmlFor="find-q" className="sr-only">Search</label>
            <input id="find-q" name="q" defaultValue={query} className="input" placeholder="HVAC in Austin, TX" autoComplete="off" />
            <button className="btn-primary">Search</button>
          </form>
          {!query ? (
            <EmptyState title="Try “HVAC in Phoenix, AZ”.">Smaller companies (20–150 reviews) are usually the best fit: busy, but no office staff to catch every call.</EmptyState>
          ) : res?.error ? (
            <EmptyState title="Search failed.">{res.error}</EmptyState>
          ) : !res?.results.length ? (
            <EmptyState title="No results.">Try another city or wording.</EmptyState>
          ) : (
            <div className="panel overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper/60 px-5 py-3 text-[13px] text-muted">
                <span>{res.results.length} results · {fresh.length} new · {withSite.length} with a website. Adding finds each email on their website.</span>
                {withSite.length ? (
                  <form action={addAllPlacesAction}>
                    <input type="hidden" name="places" value={JSON.stringify(withSite)} />
                    <SubmitButton pending="Adding and finding emails…" className="btn-primary btn-sm">Add all {withSite.length} with a website</SubmitButton>
                  </form>
                ) : null}
              </div>
              <ul>
                {res.results.map((p, i) => {
                  const have = byPlace.get(p.place_id) ?? byName.get(p.name.trim().toLowerCase());
                  return (
                    <li key={p.place_id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 ${i ? "border-t border-line" : ""}`}>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[15px] text-ink" style={{ fontWeight: 500 }}>{p.name}</div>
                        <div className="truncate text-[13px] text-faint">{p.address}</div>
                        <div className="mt-0.5 flex flex-wrap gap-x-3 text-[13px] text-muted">
                          {p.reviews !== null ? <span>{p.rating ? `${p.rating}★ · ` : ""}{p.reviews} reviews</span> : <a className="link" href={`https://www.google.com/maps/search/${encodeURIComponent(`${p.name} ${p.address}`)}`} target="_blank" rel="noopener noreferrer">Reviews ↗</a>}
                          {p.phone ? <PhoneLinks phone={p.phone} /> : null}
                          {p.website ? <a href={p.website} target="_blank" rel="noopener noreferrer" className="link">Website ↗</a> : <span>No website</span>}
                        </div>
                      </div>
                      {have ? (
                        <Link href={`/crm/companies/${have}`} className="btn-secondary btn-sm">In CRM ✓</Link>
                      ) : (
                        <form action={addPlaceAction}>
                          {(["place_id", "name", "phone", "website", "city", "state", "reviews"] as const).map((k) => (
                            <input key={k} type="hidden" name={k} value={p[k] === null ? "" : String(p[k])} />
                          ))}
                          <SubmitButton pending="Finding email…" className="btn-primary btn-sm">Add</SubmitButton>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
              {res.next ? (
                <div className="border-t border-line px-5 py-3 text-right">
                  <Link href={`/crm/find?${new URLSearchParams({ q: query, page: res.next })}`} className="btn-secondary btn-sm">More results →</Link>
                </div>
              ) : null}
            </div>
          )}
          <p className="mt-3 text-[13px] text-faint">Google doesn’t give email addresses — open the website to find one, then add it on the company page.</p>
        </>
      )}
    </>
  );
}
