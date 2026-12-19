/**
 * "Find companies": text search like "HVAC in Austin, TX". Uses Google Places API (New) when
 * GOOGLE_PLACES_API_KEY is set, otherwise TomTom Search (free plan, no card) when TOMTOM_API_KEY
 * is set. Neither returns email addresses: those come from the company's website.
 */
import "server-only";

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
};

export const placesProvider = (): "google" | "tomtom" | null =>
  process.env.GOOGLE_PLACES_API_KEY ? "google" : process.env.TOMTOM_API_KEY ? "tomtom" : null;
export const placesConfigured = () => placesProvider() !== null;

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

type Found = { results: PlaceResult[]; next: string | null; error?: string };

export async function searchPlaces(query: string, pageToken?: string): Promise<Found> {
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

const PAGE = 50;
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
    const data = (await get(`${base}/poiSearch/${encodeURIComponent(what || "HVAC")}.json?${params}`)) as { results?: TtResult[]; summary?: { totalResults?: number } };
    const results = (data.results ?? []).map(mapTomTom).filter((p): p is PlaceResult => !!p);
    const total = data.summary?.totalResults ?? 0;
    return { results, next: ofs + PAGE < Math.min(total, 950) && results.length ? String(ofs + PAGE) : null };
  } catch (e) {
    return { results: [], next: null, error: e instanceof Error ? e.message : "TomTom search failed." };
  }
}
