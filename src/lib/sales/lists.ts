/**
 * Company lists the operator adds from inside the CRM ("Add a list"), next to the heating and cooling
 * list that ships with the app.
 *
 * How it runs: the app starts a small job on GitHub (.github/workflows/company-list.yml), the same one
 * that made the first list. It reads Overture's free monthly release for the whole US in about a
 * minute, and the app then fetches the result and keeps it in a private Supabase Storage bucket. No
 * database change and no paid service. The one key it needs, GITHUB_LISTS_TOKEN, can only start and
 * read jobs of this repository. Nothing here contacts a company or adds one to the CRM.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { adminDb } from "@/lib/supabase/admin";
import { STATES, directoryInfo, isAdded, listDir, openList, type DirectoryRow, type ListIndex } from "./directory";
import KINDS from "./kinds.json";
import { firstFile } from "./zip";

export type Status = "running" | "found" | "kept" | "failed";
export type CompanyList = {
  id: string;
  /** A key from kinds.json, or "word". */
  kind: string;
  word: string;
  /** What these companies are, like "Plumbers". */
  label: string;
  /** "US" or a state code. */
  place: string;
  by: string;
  created_at: string;
  status: Status;
  /** Why it failed, in words for the operator. */
  why?: string;
  /** The list this one is a newer copy of. */
  replaces?: string;
  release?: string;
  total?: number;
  counts?: { email: number; phone: number; website: number };
  /** Overture's own names for what's in it, most common first. */
  made_of?: Array<[string, number]>;
  sample?: Array<{ name: string; city: string }>;
};

export const KIND_OPTIONS = KINDS.map((k) => ({ value: k.key, label: k.label }));
export const placeLabel = (p: string) => (p === "US" ? "All of the US" : STATES[p] ?? p);
export const listTitle = (l: Pick<CompanyList, "label" | "place">) => `${l.label}, ${l.place === "US" ? "US" : STATES[l.place] ?? l.place}`;
export const MAX_LISTS = 20;
export const RUNS_A_DAY = 10;
const MAX_ROWS = 100_000;
const MINUTE = 60_000;

// ---------------------------------------------------------------------------
// GitHub: starts the job and fetches what it made
// ---------------------------------------------------------------------------
const WORKFLOW = "company-list.yml";
const repo = () => process.env.GITHUB_LISTS_REPO || "Meargteame/ENQOR";
export const listsReady = () => !!process.env.GITHUB_LISTS_TOKEN;

class ListError extends Error {}

async function github(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`https://api.github.com/repos/${repo()}/actions/${path}`, {
      ...init,
      headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "enqor", Authorization: `Bearer ${process.env.GITHUB_LISTS_TOKEN}`, "Content-Type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ListError("GitHub didn't answer. Try again in a few minutes.");
  }
  if (res.status === 401) throw new ListError("GitHub refused the key. It may have run out: make a new one and put it in Vercel as GITHUB_LISTS_TOKEN.");
  if (res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0")) throw new ListError("GitHub is limiting requests right now. Try again in an hour.");
  if (res.status === 403 || res.status === 404) throw new ListError("The GitHub key can't run jobs for this repository. It needs “Actions: Read and write” on ENQOR.");
  if (res.status >= 400) throw new ListError(`GitHub answered with an error (${res.status}). Try again later.`);
  return res;
}

type Run = { id: number; display_title: string; status: string; conclusion: string | null; created_at: string };
const runTitle = (id: string) => `Company list ${id}`;
async function recentRuns(): Promise<Run[]> {
  const body = (await (await github(`workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=50`)).json()) as { workflow_runs?: Run[] };
  return body.workflow_runs ?? [];
}

type Made = { why: string | null; total: number; made_of: Array<[string, number]>; index: ListIndex | null; states: Record<string, DirectoryRow[]> };
const isLink = (v: unknown) => v === "" || (typeof v === "string" && /^https?:\/\//i.test(v) && v.length <= 300);
/** Only rows shaped the way the list expects; a link that isn't http(s) never gets in. */
const goodRow = (r: unknown): r is DirectoryRow =>
  Array.isArray(r) && r.length === 11 && r.every((v, i) => (i === 4 || i === 5 ? typeof v === "number" : typeof v === "string" && v.length <= 300)) && !!r[0] && !!r[1] && isLink(r[7]) && isLink(r[9]) && isLink(r[10]);

export function readMade(file: Buffer): Made {
  const raw = JSON.parse(gunzipSync(file, { maxOutputLength: 120_000_000 }).toString("utf8")) as Made;
  const states: Record<string, DirectoryRow[]> = {};
  for (const [st, rows] of Object.entries(raw.states ?? {})) if (STATES[st] && Array.isArray(rows)) states[st] = rows.filter(goodRow);
  return { why: raw.why ?? null, total: Number(raw.total) || 0, made_of: (raw.made_of ?? []).slice(0, 6).map(([k, n]) => [String(k).slice(0, 60), Number(n) || 0]), index: raw.index, states };
}

/** The finished list of one run. */
export async function fetchMade(run: Pick<Run, "id">): Promise<Made> {
  const { artifacts = [] } = (await (await github(`runs/${run.id}/artifacts`)).json()) as { artifacts?: Array<{ id: number; name: string; expired: boolean; size_in_bytes: number }> };
  const a = artifacts.find((x) => x.name === "company-list");
  if (!a || a.expired) throw new ListError("The finished list is no longer on GitHub. Start it again.");
  if (a.size_in_bytes > 40_000_000) throw new ListError("The list is too big for the app. Pick one state.");
  const zip = Buffer.from(await (await github(`artifacts/${a.id}/zip`)).arrayBuffer());
  const file = firstFile(zip, 40_000_000);
  if (!file) throw new ListError("The finished list couldn't be opened. Start it again.");
  try { return readMade(file); } catch { throw new ListError("The finished list couldn't be read. Start it again."); }
}

// ---------------------------------------------------------------------------
// Where lists are kept: a private bucket, two files each (about it, and its companies)
// ---------------------------------------------------------------------------
const BUCKET = "company-lists";
const about = (id: string) => `about/${id}.json`;
const companies = (id: string) => `companies/${id}.json.gz`;
const files = () => adminDb().storage.from(BUCKET);
const missing = (e: { message?: string } | null) => !!e && /not found|does not exist/i.test(e.message ?? "");

async function put(path: string, body: Buffer | string, contentType: string) {
  const send = () => files().upload(path, body, { upsert: true, contentType, cacheControl: "0" });
  let { error } = await send();
  if (missing(error)) {
    // First list ever: make the private bucket, then try once more.
    const made = await adminDb().storage.createBucket(BUCKET, { public: false });
    if (made.error && !/exist/i.test(made.error.message)) throw new Error(`Could not make the ${BUCKET} bucket: ${made.error.message}`);
    ({ error } = await send());
  }
  if (error) throw new Error(`Could not save ${path}: ${error.message}`);
}
async function read(path: string): Promise<Buffer | null> {
  const { data, error } = await files().download(path, {}, { cache: "no-store" });
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}
const save = (l: CompanyList) => put(about(l.id), JSON.stringify(l), "application/json");
const isListId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

export async function getList(id: string): Promise<CompanyList | null> {
  if (!isListId(id)) return null;
  const raw = await read(about(id));
  try { return raw ? (JSON.parse(raw.toString("utf8")) as CompanyList) : null; } catch { return null; }
}
/** Every added list, newest first. Empty before the first one, when there's no bucket yet. */
export async function allLists(): Promise<CompanyList[]> {
  const { data, error } = await files().list("about", { limit: 100 });
  if (error && !missing(error)) throw new Error(`Could not read the lists: ${error.message}`);
  if (!data) return [];
  const got = await Promise.all(data.map((f) => getList(f.name.replace(/\.json$/, ""))));
  return got.filter((l): l is CompanyList => !!l).sort((a, b) => b.created_at.localeCompare(a.created_at));
}
/** The list's place for browse(), reading it into memory if this server hasn't got it yet. Null when it's gone. */
export async function listPlace(l: CompanyList): Promise<string | null> {
  const dir = listDir(l.id);
  if (directoryInfo(dir)) return dir;
  const raw = await read(companies(l.id));
  if (!raw) return null;
  const { index, states } = JSON.parse(gunzipSync(raw).toString("utf8")) as { index: ListIndex; states: Record<string, DirectoryRow[]> };
  openList(l.id, index, states);
  return isAdded(dir) ? dir : null;
}

// ---------------------------------------------------------------------------
// What the operator can do
// ---------------------------------------------------------------------------
type Said = { ok: boolean; text: string };
const WORD = /^[a-z][a-z &-]{2,39}$/i;

/** Starts one job. Refuses when one is still going, or after RUNS_A_DAY in 24 hours, going by GitHub's own record. */
export async function startList(input: { kind: string; word?: string; place: string; replaces?: string }, by: string): Promise<Said> {
  if (!listsReady()) return { ok: false, text: "Set up the GitHub key first." };
  const word = (input.word ?? "").trim().replace(/\s+/g, " ");
  const kind = word ? "word" : input.kind;
  const known = KINDS.find((k) => k.key === kind);
  if (word && !WORD.test(word)) return { ok: false, text: "Type the business in 3 to 40 letters, like “chimney sweep”." };
  if (!word && !known) return { ok: false, text: "Pick a type of business, or type your own." };
  if (input.place !== "US" && !STATES[input.place]) return { ok: false, text: "Pick a place." };
  const lists = await allLists();
  if (lists.some((l) => l.status === "running" && Date.now() - Date.parse(l.created_at) < 30 * MINUTE)) return { ok: false, text: "One list is still being made. Wait until it's done, then start the next." };
  if (!input.replaces && lists.length >= MAX_LISTS) return { ok: false, text: `You have ${MAX_LISTS} lists. Remove one first.` };
  const l: CompanyList = {
    id: randomUUID(), kind, word: word.toLowerCase(), label: known?.label ?? word[0].toUpperCase() + word.slice(1), place: input.place,
    by, created_at: new Date().toISOString(), status: "running", ...(input.replaces ? { replaces: input.replaces } : {}),
  };
  try {
    const runs = await recentRuns();
    if (runs.some((r) => r.status !== "completed")) return { ok: false, text: "One list is still being made. Wait until it's done, then start the next." };
    if (runs.filter((r) => Date.now() - Date.parse(r.created_at) < 24 * 60 * MINUTE).length >= RUNS_A_DAY) return { ok: false, text: `That's ${RUNS_A_DAY} lists in a day, the most the app will start. Try again tomorrow.` };
    // Saved before it starts, so a list that's being made can never be lost track of.
    await save(l);
    await github(`workflows/${WORKFLOW}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main", inputs: { id: l.id, kind: l.kind, word: l.word, place: l.place } }) });
  } catch (e) {
    if (!(e instanceof ListError)) throw e;
    await files().remove([about(l.id)]);
    return { ok: false, text: e.message };
  }
  return { ok: true, text: "Started. It takes about a minute." };
}

const TOO_LONG = "It took too long and was stopped. Start it again.";
/** Looks at lists that are being made and fetches the finished ones. Safe to call as often as you like. */
export async function checkLists(lists: CompanyList[]): Promise<boolean> {
  const running = lists.filter((l) => l.status === "running");
  if (!running.length || !listsReady()) return false;
  let runs: Run[];
  try { runs = await recentRuns(); } catch (e) { if (e instanceof ListError) return false; throw e; }
  let changed = false;
  for (const l of running) {
    const age = Date.now() - Date.parse(l.created_at);
    const run = runs.find((r) => r.display_title === runTitle(l.id));
    const done = await finish(l, run, age);
    if (!done) continue;
    // Kept, removed or picked up by another tab meanwhile: leave that as it is.
    if ((await getList(l.id))?.status === "running") await save(done);
    changed = true;
  }
  return changed;
}

async function finish(l: CompanyList, run: Run | undefined, age: number): Promise<CompanyList | null> {
  const failed = (why: string): CompanyList => ({ ...l, status: "failed", why });
  if (!run) return age > 5 * MINUTE ? failed("GitHub never started it. Try again.") : null;
  if (run.status !== "completed") return age > 30 * MINUTE ? failed(TOO_LONG) : null;
  if (run.conclusion !== "success") return failed(run.conclusion === "timed_out" || run.conclusion === "cancelled" ? TOO_LONG : "The job on GitHub stopped before it was done. Try again, and if it stops twice the list source may have changed.");
  let made: Made;
  try { made = await fetchMade(run); } catch (e) { if (e instanceof ListError) return failed(e.message); throw e; }
  const rows = Object.values(made.states).flat();
  if (made.why === "too_many" || rows.length > MAX_ROWS) return failed(`That's ${made.total.toLocaleString("en-US")} companies, more than the app can hold (${MAX_ROWS.toLocaleString("en-US")}). Pick one state instead.`);
  if (!rows.length || !made.index) return failed(l.kind === "word" ? "Nothing found. Try another word for the same business, or a wider place." : "Nothing found there. Try a wider place.");
  const index: ListIndex = {
    ...made.index, total: rows.length,
    states: Object.fromEntries(Object.entries(made.index.states).filter(([st]) => made.states[st]?.length).map(([st, s]) => [st, { ...s, count: made.states[st].length }])),
    named: KINDS.find((k) => k.key === l.kind)?.words ?? l.word.split(/[^a-z]+/).filter((w) => w.length > 2).map((w) => w.replace(/(?<=.{4})(ers?|ings?|s)$/, "")).join("|"),
    where: l.place === "US" ? "the US" : STATES[l.place],
  };
  await put(companies(l.id), gzipSync(JSON.stringify({ index, states: made.states })), "application/gzip");
  const n = (k: number) => rows.filter((r) => r[k]).length;
  const step = Math.max(1, Math.floor(rows.length / 8));
  return {
    ...l, status: "found", release: made.index.release, total: rows.length, made_of: made.made_of,
    counts: { email: n(8), phone: n(6), website: n(7) },
    sample: rows.filter((_, i) => i % step === 0).slice(0, 8).map((r) => ({ name: r[1], city: [r[2], Object.keys(made.states).find((s) => made.states[s].includes(r))].filter(Boolean).join(", ") })),
  };
}

/** Keeps a finished list. A newer copy takes the old one's place. */
export async function keepList(id: string): Promise<CompanyList | null> {
  const l = await getList(id);
  if (!l || l.status !== "found") return null;
  await save({ ...l, status: "kept" });
  if (l.replaces && l.replaces !== l.id) await dropList(l.replaces);
  return l;
}
/** Removes a list and its companies from storage. Companies already added to the CRM stay there. */
export async function dropList(id: string) {
  if (!isListId(id)) return;
  const { error } = await files().remove([about(id), companies(id)]);
  if (error) throw new Error(`Could not remove the list: ${error.message}`);
}
