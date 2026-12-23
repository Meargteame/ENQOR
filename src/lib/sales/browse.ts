/**
 * The company list behind /crm/find with its filters and counts. Only what the list really holds can
 * be filtered or counted across all of it: place, phone, website, listed email, Facebook. Contact
 * forms, pictures and 24/7 come from each website while the page is open (find-results.tsx).
 */
import "server-only";
import { phoneKey } from "./contact";
import { STATES, cityKey, directoryInfo, readyOrder, resolvePlace } from "./directory";
import { isHvac, mapListed, placesNear, placesProvider, searchPlaces, splitQuery, type PlaceResult } from "./places";

export const HAS = ["email", "phone", "website", "nosite", "facebook"] as const;
export type Has = (typeof HAS)[number];
export const SORTS = ["reach", "name", "near"] as const;
export type Sort = (typeof SORTS)[number];
export const SIZES = [24, 50, 100] as const;

export type Known = { place_id?: string | null; email?: string | null; phone?: string | null; name: string; state?: string | null };
/** A quick "is it in the CRM?" for tens of thousands of companies; same rule as sameLead. */
export function knownCheck(companies: Known[]): (p: Known) => boolean {
  const set = new Set<string>();
  for (const c of companies) {
    if (c.place_id) set.add(c.place_id);
    if (c.email) set.add(c.email.toLowerCase());
    const p = phoneKey(c.phone);
    if (p) set.add(p);
    set.add(`${c.name.trim().toLowerCase()}|${c.state?.toUpperCase() ?? "*"}`);
  }
  if (!set.size) return () => false;
  return (c) => {
    const p = phoneKey(c.phone);
    const name = c.name.trim().toLowerCase();
    return (!!c.place_id && set.has(c.place_id)) || (!!c.email && set.has(c.email.toLowerCase())) || (!!p && set.has(p)) || set.has(`${name}|${c.state}`) || set.has(`${name}|*`);
  };
}

const everyone = new Map<string, PlaceResult[]>();
function everyCompany(dir?: string): PlaceResult[] {
  const key = dir ?? "";
  let all = everyone.get(key);
  if (!all) everyone.set(key, (all = readyOrder(dir).map(mapListed)));
  return all;
}

const TESTS: Record<Has, (p: PlaceResult) => boolean> = {
  email: (p) => !!p.email, phone: (p) => !!p.phone, website: (p) => !!p.website, nosite: (p) => !p.website, facebook: (p) => !!p.facebook,
};

export type Filters = {
  /** A city, ZIP, state or three-digit area code. Wins over state and city. */
  q?: string;
  state?: string;
  /** "phoenix|AZ" */
  city?: string;
  has?: Has[];
  sort?: Sort;
  /** Where to go on from: a place in the filtered order, so adding companies never makes "More" skip others. */
  from?: number;
  size?: number;
  /** Companies already in the CRM. Left out, unless showKnown. */
  inCrm?: Known[];
  showKnown?: boolean;
};
export type Counts = Record<Has | "all", number>;
export type Browse = { results: PlaceResult[]; next: string | null; total: number; counts: Counts | null; hidden: number; where: string; error?: string };

export async function browse(f: Filters, dir?: string): Promise<Browse> {
  const none = (error: string): Browse => ({ results: [], next: null, total: 0, counts: null, hidden: 0, where: "", error });
  const size = f.size ?? SIZES[0];
  const from = Math.max(0, Math.floor(f.from ?? 0) || 0);
  const q = f.q?.trim() ?? "";
  let pool: PlaceResult[];
  let where: string;
  if (/^\d{3}$/.test(q)) {
    pool = everyCompany(dir).filter((p) => phoneKey(p.phone)?.startsWith(q));
    where = `with area code ${q}`;
  } else if (q) {
    const parsed = splitQuery(q);
    const place = parsed.where ?? (resolvePlace(parsed.what, dir) ? parsed.what : null);
    const what = parsed.where ? parsed.what : "";
    if (!isHvac(what) && placesProvider()) {
      // Another trade: the list doesn't have those, TomTom might. No counts for the whole of it.
      const r = await searchPlaces(q, String(from), "any", dir);
      return r.error ? none(r.error) : { results: r.results, next: r.next, total: r.results.length, counts: null, hidden: 0, where: "found" };
    }
    if (!place) return none(`Couldn't find “${q}”. Type a city and state (“Austin, TX”), a ZIP code or an area code.`);
    const near = await placesNear(what, place, dir);
    if ("error" in near) return none(near.error);
    pool = near.items;
    where = near.radius ? `within ${near.radius} miles of ${near.place}` : `in ${near.place}`;
  } else {
    const [city, cityState] = (f.city ?? "").split("|");
    const state = cityState || f.state;
    pool = state ? everyCompany(dir).filter((p) => p.state === state && (!city || cityKey(p.city ?? "") === city)) : everyCompany(dir);
    where = city ? `in ${pool[0]?.city ?? city}, ${state}` : state ? `in ${STATES[state] ?? state}` : "in the US";
  }

  const known = knownCheck(f.showKnown ? [] : (f.inCrm ?? []));
  const counts: Counts = { all: 0, email: 0, phone: 0, website: 0, nosite: 0, facebook: 0 };
  const has = f.has ?? [];
  if (f.sort === "name") pool = [...pool].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.place_id.localeCompare(b.place_id));
  if (f.sort === "near" && q) pool = [...pool].sort((a, b) => (a.miles ?? 1e9) - (b.miles ?? 1e9) || a.place_id.localeCompare(b.place_id));
  const results: PlaceResult[] = [];
  let next: string | null = null, total = 0, hidden = 0;
  pool.forEach((p, i) => {
    if (known(p)) { hidden++; return; }
    counts.all++;
    for (const h of HAS) if (TESTS[h](p)) counts[h]++;
    if (!has.every((h) => TESTS[h](p))) return;
    total++;
    if (i < from) return;
    if (results.length < size) results.push(p);
    else next ??= String(i);
  });
  return { results, next, total, counts, hidden, where };
}

export type PlaceOption = { value: string; label: string; count: number };
/** The states on the list, A to Z. */
export function stateOptions(dir?: string): PlaceOption[] {
  return Object.entries(directoryInfo(dir)?.states ?? {}).map(([value, s]) => ({ value, label: STATES[value] ?? value, count: s.count })).sort((a, b) => a.label.localeCompare(b.label));
}
/** The cities with the most companies, in one state or across the US. The one picked is always there. */
export function cityOptions(state: string | undefined, picked: string | undefined, dir?: string, max = 80): PlaceOption[] {
  const nameOf = new Map<string, string>();
  const n = new Map<string, number>();
  for (const p of everyCompany(dir)) {
    if (!p.city || (state && p.state !== state)) continue;
    const key = `${cityKey(p.city)}|${p.state}`;
    if (!nameOf.has(key)) nameOf.set(key, state ? p.city : `${p.city}, ${p.state}`);
    n.set(key, (n.get(key) ?? 0) + 1);
  }
  const all = [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = all.slice(0, max);
  const own = picked && !top.some(([k]) => k === picked) ? all.filter(([k]) => k === picked) : [];
  return [...own, ...top].map(([value, count]) => ({ value, label: nameOf.get(value)!, count }));
}
