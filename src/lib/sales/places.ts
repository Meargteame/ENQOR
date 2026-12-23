/**
 * "Find companies": text search like "HVAC in Austin, TX". HVAC searches use the built-in company
 * list (directory.ts, no key) and add whatever TomTom has on top when TOMTOM_API_KEY is set. Other
 * trades, or a copy without the list, use Google Places (GOOGLE_PLACES_API_KEY) or TomTom alone.
 * Pictures, contact forms and most emails come from each company's own website (website.ts).
 */
import "server-only";
import { phoneKey, siteHost } from "./contact";
import { RADIUS_MILES, STATES, directoryInfo, knownCheck, readyOrder, resolvePlace, searchDirectory, type DirectoryHit, type Known } from "./directory";

export type PlaceResult = {
  place_id: string;
  name: string;
  address: string;
  phone: string | null;
  website: string | null;
  reviews: number | null;
  rating: number | null;
  city: string | null;
  state: string | null;
  email?: string | null;
  facebook?: string | null;
  instagram?: string | null;
  miles?: number | null;
};

export const placesProvider = (): "google" | "tomtom" | null =>
  process.env.GOOGLE_PLACES_API_KEY ? "google" : process.env.TOMTOM_API_KEY ? "tomtom" : null;
export const placesConfigured = () => directoryInfo() !== null || placesProvider() !== null;

type Raw = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  userRatingCount?: number;
  rating?: number;
  addressComponents?: Array<{ shortText?: string; longText?: string; types?: string[] }>;
};

export function mapPlace(p: Raw): PlaceResult | null {
  if (!p.id || !p.displayName?.text) return null;
  const part = (type: string, short = false) => {
    const c = p.addressComponents?.find((a) => a.types?.includes(type));
    return (short ? c?.shortText : c?.longText) ?? null;
  };
  return {
    place_id: p.id,
    name: p.displayName.text,
    address: p.formattedAddress ?? "",
    phone: p.nationalPhoneNumber ?? null,
    website: p.websiteUri ?? null,
    reviews: typeof p.userRatingCount === "number" ? p.userRatingCount : null,
    rating: typeof p.rating === "number" ? p.rating : null,
    city: part("locality") ?? part("postal_town") ?? part("sublocality"),
    state: part("administrative_area_level_1", true),
  };
}

export type SiteFilter = "any" | "with" | "without";
type Found = { results: PlaceResult[]; next: string | null; error?: string; /** Known only with the built-in list. */ total?: number; place?: string; radius?: number | null };

export async function searchPlaces(query: string, pageToken?: string, site: SiteFilter = "any", dir?: string): Promise<Found> {
  const parsed = splitQuery(query.slice(0, 200));
  if (directoryInfo(dir)) {
    // "Phoenix, AZ" on its own means HVAC companies there.
    const where = parsed.where ?? (resolvePlace(parsed.what, dir) ? parsed.what : null);
    const what = parsed.where ? parsed.what : "";
    if (!where) return { results: [], next: null, error: "Add a city, like “HVAC in Austin, TX”." };
    if (isHvac(what) || !placesProvider()) return searchList(what, where, pageToken, site, dir);
  }
  if (!parsed.where && looksLikePlace(parsed.what)) query = `HVAC in ${parsed.what}`;
  const provider = placesProvider();
  if (provider === "tomtom") return searchTomTom(query, pageToken);
  if (!provider) return { results: [], next: null, error: "not-configured" };
  return searchGoogle(query, pageToken);
}

async function searchGoogle(query: string, pageToken?: string): Promise<Found> {
  const key = process.env.GOOGLE_PLACES_API_KEY!;
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask":
        "places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.userRatingCount,places.rating,places.addressComponents,nextPageToken",
    },
    body: JSON.stringify({ textQuery: query.slice(0, 200), regionCode: "US", pageSize: 20, ...(pageToken ? { pageToken } : {}) }),
    cache: "no-store",
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const msg = /API_KEY_INVALID|PERMISSION_DENIED|SERVICE_DISABLED/.test(detail)
      ? "Google refused the key. Check the key is right and Places API (New) is enabled for it."
      : `Google Places error ${res.status}.`;
    return { results: [], next: null, error: msg };
  }
  const data = (await res.json()) as { places?: Raw[]; nextPageToken?: string };
  return { results: (data.places ?? []).map(mapPlace).filter((p): p is PlaceResult => !!p), next: data.nextPageToken ?? null };
}

// ---------------------------------------------------------------------------
// TomTom Search API (free plan: 2,500 requests a day, no card)
// ---------------------------------------------------------------------------
type TtResult = {
  id?: string;
  type?: string;
  poi?: { name?: string; phone?: string; url?: string };
  address?: { freeformAddress?: string; municipality?: string; countrySubdivision?: string; countrySubdivisionCode?: string };
  position?: { lat: number; lon: number };
};

export function mapTomTom(r: TtResult): PlaceResult | null {
  if (!r.id || !r.poi?.name) return null;
  const st = r.address?.countrySubdivisionCode ?? r.address?.countrySubdivision ?? null;
  const url = r.poi.url ? (/^https?:\/\//i.test(r.poi.url) ? r.poi.url : `https://${r.poi.url}`) : null;
  return {
    place_id: `tt:${r.id}`,
    name: r.poi.name,
    address: r.address?.freeformAddress ?? "",
    phone: r.poi.phone ?? null,
    website: url,
    reviews: null,
    rating: null,
    city: r.address?.municipality ?? null,
    state: st && st.length <= 3 ? st : null,
  };
}

/** "HVAC in Phoenix, AZ" → what = "HVAC", where = "Phoenix, AZ". No " in " → search the whole text. */
export function splitQuery(q: string): { what: string; where: string | null } {
  const m = q.match(/^(.*?)\s+(?:in|near)\s+(.+)$/i);
  return m ? { what: m[1].trim(), where: m[2].trim() } : { what: q.trim(), where: null };
}

/** "Austin, TX", "Austin TX" or a ZIP, for when there's no list to check it against. */
export function looksLikePlace(q: string): boolean {
  const t = q.trim();
  const last = t.split(/[\s,]+/).slice(-1)[0]?.toUpperCase() ?? "";
  return /^\d{5}$/.test(t) || (/[\s,]/.test(t) && !!STATES[last]) || Object.values(STATES).some((s) => t.toLowerCase().endsWith(s.toLowerCase()));
}

const PAGE = 50;
const isHvac = (w: string) => !w.trim() || /^(hvac|a\/?c|ac|air ?conditioning|heating( and| &)? (cooling|air)|heating|cooling)( (company|companies|contractors?|services?|repair))?$/i.test(w.trim());
const HVAC_TERMS = ["HVAC", "air conditioning", "heating and cooling", "heating and air", "AC repair", "furnace repair"];
/** One search for most words; HVAC-type searches fan out to the names HVAC companies actually use. */
export function searchTerms(what: string): string[] {
  const w = what.trim();
  if (isHvac(w)) return HVAC_TERMS;
  return [w];
}
async function searchTomTom(query: string, pageToken?: string): Promise<Found> {
  const key = process.env.TOMTOM_API_KEY!;
  const base = "https://api.tomtom.com/search/2";
  const ofs = Math.max(0, Math.min(900, Number(pageToken) || 0));
  const { what, where } = splitQuery(query.slice(0, 200));
  const get = async (url: string) => {
    const res = await fetch(url, { cache: "no-store" });
    if (res.status === 403 || res.status === 401) throw new Error("TomTom refused the key. Check TOMTOM_API_KEY.");
    if (res.status === 429) throw new Error("TomTom's free daily limit is used up. Try again tomorrow.");
    if (!res.ok) throw new Error(`TomTom error ${res.status}.`);
    return res.json();
  };
  try {
    const params = new URLSearchParams({ key, countrySet: "US", limit: String(PAGE), ofs: String(ofs) });
    if (where) {
      const geo = (await get(`${base}/geocode/${encodeURIComponent(where)}.json?${new URLSearchParams({ key, countrySet: "US", limit: "1" })}`)) as { results?: TtResult[] };
      const pos = geo.results?.[0]?.position;
      if (!pos) return { results: [], next: null, error: `Couldn't find “${where}”. Try “City, ST”.` };
      params.set("lat", String(pos.lat));
      params.set("lon", String(pos.lon));
      params.set("radius", "40000");
    }
    // Name search only finds businesses with the word in their name, so for HVAC also search the
    // words HVAC companies actually use ("Heating & Cooling", "Air Conditioning"…) and merge.
    const terms = searchTerms(what);
    const pages = await Promise.all(terms.map((term) => get(`${base}/poiSearch/${encodeURIComponent(term)}.json?${params}`) as Promise<{ results?: TtResult[]; summary?: { totalResults?: number } }>));
    const seen = new Set<string>();
    const results: PlaceResult[] = [];
    for (const page of pages) for (const r of page.results ?? []) {
      const pl = mapTomTom(r);
      const k = pl && `${pl.name.toLowerCase()}|${(pl.phone ?? pl.address).toLowerCase()}`;
      if (pl && k && !seen.has(pl.place_id) && !seen.has(k)) { seen.add(pl.place_id); seen.add(k); results.push(pl); }
    }
    results.sort((x, y) => Number(!!y.website) - Number(!!x.website));
    const more = pages.some((pg) => ofs + PAGE < Math.min(pg.summary?.totalResults ?? 0, 950));
    return { results, next: more && results.length ? String(ofs + PAGE) : null };
  } catch (e) {
    return { results: [], next: null, error: e instanceof Error ? e.message : "TomTom search failed." };
  }
}

// ---------------------------------------------------------------------------
// The built-in list, with TomTom on top
// ---------------------------------------------------------------------------
export const LIST_PAGE = 24;
const orNull = (s: string) => s || null;
export function mapListed({ row: r, state, miles }: DirectoryHit): PlaceResult {
  return {
    place_id: `ov:${r[0]}`, name: r[1], address: [r[2], [state, r[3]].filter(Boolean).join(" ")].filter(Boolean).join(", "),
    phone: phoneKey(r[6]) ? r[6].replace(/^\+?1?\D*(\d{3})\D*(\d{3})\D*(\d{4})$/, "($1) $2-$3") : orNull(r[6]),
    website: orNull(r[7]), reviews: null, rating: null, city: orNull(r[2]), state, email: orNull(r[8]), facebook: orNull(r[9]), instagram: orNull(r[10]), miles,
  };
}

/** One entry per company: the same phone, or the same name in the same city. Gaps are filled from the copy that's dropped. */
export function mergePlaces(lists: PlaceResult[][]): PlaceResult[] {
  const out: PlaceResult[] = [];
  const seen = new Map<string, PlaceResult>();
  for (const p of lists.flat()) {
    const city = (p.city ?? "").toLowerCase();
    const host = siteHost(p.website);
    const keys = [p.place_id, phoneKey(p.phone), `${p.name.toLowerCase().replace(/[^a-z0-9]/g, "")}|${city}`, host && !/(facebook|yelp|google|angi|homeadvisor|business\.site)\b/.test(host) ? `${host}|${city}` : null].filter((k): k is string => !!k);
    const same = keys.map((k) => seen.get(k)).find(Boolean);
    if (same) {
      for (const f of ["phone", "website", "email", "facebook", "instagram"] as const) same[f] ??= p[f] ?? null;
      for (const k of keys) if (!seen.has(k)) seen.set(k, same);
      continue;
    }
    const copy = { ...p };
    out.push(copy);
    for (const k of keys) seen.set(k, copy);
  }
  return out;
}

/**
 * What the page opens on: companies not in the CRM yet, worth contacting first. `from` is a place in
 * the full order, so adding some to the CRM never makes "More" skip others.
 */
export function readyCompanies(o: { state?: string | null; site?: SiteFilter; from?: number; inCrm?: Known[] }, dir?: string): Found {
  const known = knownCheck(o.inCrm ?? []);
  const from = Math.max(0, Math.floor(o.from ?? 0) || 0);
  const results: PlaceResult[] = [];
  let next: string | null = null;
  let total = 0;
  readyOrder(dir).forEach((h, i) => {
    if (o.state && h.state !== o.state) return;
    if (o.site && o.site !== "any" && (o.site === "with") !== !!h.row[7]) return;
    if (known(h)) return;
    total++;
    if (i < from) return;
    if (results.length < LIST_PAGE) results.push(mapListed(h));
    else next ??= String(i);
  });
  return { results, next, total };
}

const extras = new Map<string, { at: number; results: PlaceResult[] }>();
async function tomTomExtras(where: string): Promise<PlaceResult[]> {
  if (!process.env.TOMTOM_API_KEY) return [];
  const key = where.toLowerCase();
  const hit = extras.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.results;
  const { results, error } = await searchTomTom(`HVAC in ${where}`).catch((): Found => ({ results: [], next: null, error: "failed" }));
  if (extras.size > 100) extras.clear();
  if (!error) extras.set(key, { at: Date.now(), results });
  return results;
}

async function searchList(what: string, where: string, pageToken: string | undefined, site: SiteFilter, dir?: string): Promise<Found> {
  const place = resolvePlace(where, dir);
  if (!place) return { results: [], next: null, error: `Couldn't find “${where}”. Check the spelling, add the state (“Austin, TX”), or try the nearest larger city.` };
  const hvac = isHvac(what);
  const listed = searchDirectory(place, hvac ? "" : what, dir).map(mapListed);
  const more = hvac && place.at ? await tomTomExtras(where) : [];
  const all = mergePlaces([listed, more]).filter((p) => site === "any" || (site === "with") === !!p.website);
  const from = Math.max(0, Number(pageToken) || 0);
  const next = from + LIST_PAGE < all.length ? String(from + LIST_PAGE) : null;
  return { results: all.slice(from, from + LIST_PAGE), next, total: all.length, place: place.label, radius: place.at ? RADIUS_MILES : null };
}
