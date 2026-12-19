/**
 * "Find companies": Google Places API (New) text search, e.g. "HVAC in Austin, TX".
 * Off until GOOGLE_PLACES_API_KEY is set. Places doesn't return email addresses: those come
 * from the company's website.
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

export const placesConfigured = () => !!process.env.GOOGLE_PLACES_API_KEY;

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

export async function searchPlaces(query: string, pageToken?: string): Promise<{ results: PlaceResult[]; next: string | null; error?: string }> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return { results: [], next: null, error: "not-configured" };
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
