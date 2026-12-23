/**
 * The company list behind "Find companies": US heating and cooling companies taken from Overture Maps
 * Places (open data, free to store and use; see data/hvac/README.md), one small file per state.
 * No key, no daily limit and no outside request when searching. Rebuilt by
 * scripts/build-hvac-directory.py. If the files aren't there, search falls back to TomTom.
 */
import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { phoneKey, siteHost } from "./contact";

/** id, name, city, zip, lat, lon, phone, website, email, facebook, instagram */
export type DirectoryRow = [string, string, string, string, number, number, string, string, string, string, string];
type Index = { release: string; built: string; total: number; states: Record<string, { count: number; box: [number, number, number, number] }>; cities: Record<string, [number, number, number]> };

export const STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};
const BY_NAME = new Map(Object.entries(STATES).map(([k, v]) => [v.toLowerCase(), k]));

const defaultDir = () => path.join(process.cwd(), "data", "hvac");
const cache = new Map<string, unknown>();
function load<T>(file: string): T | null {
  if (cache.has(file)) return cache.get(file) as T;
  if (!existsSync(file)) return null;
  const data = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as T;
  cache.set(file, data);
  return data;
}
export const directoryInfo = (dir = defaultDir()) => load<Index>(path.join(dir, "index.json.gz"));

/** "St. Louis" and "Saint Louis", "Ft Worth" and "Fort Worth" are the same city. Same rule as the build script. */
export const cityKey = (s: string) =>
  s.toLowerCase().replace(/[.'’]/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/^st /, "saint ").replace(/^ft /, "fort ").replace(/^mt /, "mount ");

export type Place = { label: string; state: string | null; at: [number, number] | null };
export function resolvePlace(where: string, dir = defaultDir()): Place | null {
  const index = directoryInfo(dir);
  const text = where.trim().replace(/,?\s+(usa|us|united states)$/i, "");
  if (!index || !text) return null;
  const zip = text.match(/^(\d{5})(-\d{4})?$/)?.[1];
  if (zip) {
    for (const st of Object.keys(index.states)) {
      const hits = rowsFor(st, dir).filter((r) => r[3] === zip);
      if (hits.length) return { label: zip, state: st, at: [hits[0][4], hits[0][5]] };
    }
    return null;
  }
  const asState = (s: string) => (STATES[s.trim().toUpperCase()] ? s.trim().toUpperCase() : BY_NAME.get(s.trim().toLowerCase()) ?? null);
  const city = (name: string, st: string): Place | null => {
    const c = index.cities[`${cityKey(name)}|${st}`];
    return c ? { label: `${name.trim()}, ${st}`, state: st, at: [c[0], c[1]] } : null;
  };
  // "City, ST", "City ST", "City Statename"
  const words = text.split(/[\s,]+/);
  for (const n of [1, 2, 3]) {
    if (words.length <= n) break;
    const st = asState(words.slice(-n).join(" "));
    const hit = st && city(words.slice(0, -n).join(" "), st);
    if (hit) return hit;
  }
  if (/^new york( city)?$|^nyc$/i.test(text)) return city("New York", "NY");
  const st = asState(text);
  if (st) return { label: STATES[st], state: st, at: null };
  // City only: the state with the most companies in a city of that name.
  let best: { st: string; n: number } | null = null;
  for (const s of Object.keys(STATES)) {
    const c = index.cities[`${cityKey(text)}|${s}`];
    if (c && (!best || c[2] > best.n)) best = { st: s, n: c[2] };
  }
  return best ? city(text, best.st) : null;
}

const rowsFor = (state: string, dir: string) => load<DirectoryRow[]>(path.join(dir, `${state}.json.gz`)) ?? [];

export function miles(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLon - aLon) * rad) / 2) ** 2;
  return 7917.6 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const reach = (r: DirectoryRow) => (r[8] ? 4 : 0) + (r[7] ? 3 : 0) + (r[6] ? 2 : 0) + (r[9] ? 1 : 0);
/** Named for heating and cooling homes, not for duct cleaning, appliances, heating oil or big commercial jobs. */
export const looksRight = (name: string) =>
  /\b(hvac|heating|heat|cooling|cool|air|a\/?c|furnace|comfort|climate)\b/i.test(name) &&
  !/\b(ducts?|vents?|chimney|appliances?|commercial|industrial|engineer\w*|controls?|insulation|auto\w*|fireplaces?|oil|fuels?|propane|marine|equipment|consult\w*|test(ing)?|balanc\w*|rentals?)\b/i.test(name);

/** Same mix every time, so "More" never repeats or skips a company, but not all of Alaska first. */
function shuffleKey(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

const ready = new Map<string, DirectoryHit[]>();
/**
 * The whole list, companies worth contacting first: local ones (one name, one website), named for
 * heating and cooling, with an email, website and phone. The list doesn't say how many people a
 * company has, so one location is the nearest sign of a small one.
 */
export function readyOrder(dir = defaultDir()): DirectoryHit[] {
  const hit = ready.get(dir);
  if (hit) return hit;
  const all = Object.keys(directoryInfo(dir)?.states ?? {}).flatMap((state) => rowsFor(state, dir).map((row) => ({ row, state, miles: null })));
  const names = new Map<string, number>(), hosts = new Map<string, number>();
  const count = (m: Map<string, number>, k: string | null) => { if (k) m.set(k, (m.get(k) ?? 0) + 1); };
  for (const { row } of all) { count(names, cityKey(row[1])); count(hosts, siteHost(row[7])); }
  const scored = all.map((h) => {
    const host = siteHost(h.row[7]);
    const local = names.get(cityKey(h.row[1]))! < 3 && (!host || hosts.get(host) === 1);
    return { h, score: (looksRight(h.row[1]) ? 20 : 0) + (local ? 10 : 0) + reach(h.row), mix: shuffleKey(h.row[0]) };
  });
  const out = scored.sort((a, b) => b.score - a.score || a.mix - b.mix).map((s) => s.h);
  ready.set(dir, out);
  return out;
}

export type Known = { place_id?: string | null; email?: string | null; phone?: string | null; name: string; state?: string | null };
/** A quick "is it in the CRM?" for tens of thousands of rows; same rule as sameLead. */
export function knownCheck(companies: Known[]): (h: DirectoryHit) => boolean {
  const set = new Set<string>();
  for (const c of companies) {
    const name = c.name.trim().toLowerCase();
    if (c.place_id) set.add(c.place_id);
    if (c.email) set.add(c.email.toLowerCase());
    const p = phoneKey(c.phone);
    if (p) set.add(p);
    set.add(`${name}|${c.state?.toUpperCase() ?? "*"}`);
  }
  return ({ row, state }) => {
    const p = phoneKey(row[6]);
    const name = row[1].trim().toLowerCase();
    return set.has(`ov:${row[0]}`) || (!!row[8] && set.has(row[8].toLowerCase())) || (!!p && set.has(p)) || set.has(`${name}|${state}`) || set.has(`${name}|*`);
  };
}

export const RADIUS_MILES = 25;
export type DirectoryHit = { row: DirectoryRow; state: string; miles: number | null };
/** Every listed company around a place, easiest to contact first. `what` narrows by name; empty means all. */
export function searchDirectory(place: Place, what = "", dir = defaultDir()): DirectoryHit[] {
  const index = directoryInfo(dir);
  if (!index) return [];
  const words = cityKey(what).split(" ").filter(Boolean);
  const pad = RADIUS_MILES / 69;
  const states = !place.at
    ? [place.state!]
    : Object.entries(index.states).filter(([, s]) => {
        const [lat, lon] = place.at!;
        const lonPad = pad / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
        return lat >= s.box[0] - pad && lat <= s.box[2] + pad && lon >= s.box[1] - lonPad && lon <= s.box[3] + lonPad;
      }).map(([st]) => st);
  const out: DirectoryHit[] = [];
  for (const state of states) {
    for (const row of rowsFor(state, dir)) {
      const d = place.at ? miles(place.at[0], place.at[1], row[4], row[5]) : null;
      if (d !== null && d > RADIUS_MILES) continue;
      if (words.length) { const name = cityKey(row[1]); if (!words.every((w) => name.includes(w))) continue; }
      out.push({ row, state, miles: d });
    }
  }
  return out.sort((a, b) => Number(looksRight(b.row[1])) - Number(looksRight(a.row[1])) || reach(b.row) - reach(a.row) || (a.miles ?? 0) - (b.miles ?? 0) || a.row[1].localeCompare(b.row[1]));
}
