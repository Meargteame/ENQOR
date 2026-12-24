/** Lists the operator adds from inside the CRM: starting a job, fetching what it made, keeping and removing. */
import { deflateRawSync, gzipSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { browse, cityOptions, stateOptions } from "@/lib/sales/browse";
import { directoryInfo, isAdded, listDir } from "@/lib/sales/directory";
import { listSource, otherTrade } from "@/lib/sales/contact";
import KINDS from "@/lib/sales/kinds.json";
import { RUNS_A_DAY, allLists, checkLists, dropList, getList, keepList, listPlace, listTitle, startList, type CompanyList } from "@/lib/sales/lists";
import { firstFile } from "@/lib/sales/zip";

/** Storage as Supabase answers it: no bucket until one is made, files by path. */
const files = new Map<string, Buffer>();
let bucket = false, down = false;
const no = (message: string) => ({ data: null, error: { message } });
vi.mock("@/lib/supabase/admin", () => ({
  adminDb: () => ({
    storage: {
      createBucket: async (_: string, o: { public: boolean }) => { expect(o.public).toBe(false); bucket = true; return { data: {}, error: null }; },
      from: () => ({
        upload: async (p: string, body: Buffer | string) => { if (!bucket) return no("Bucket not found"); files.set(p, Buffer.from(body as string)); return { data: {}, error: null }; },
        download: async (p: string) => (files.has(p) ? { data: new Blob([new Uint8Array(files.get(p)!)]), error: null } : no("Object not found")),
        list: async (dir: string) => (down ? no("fetch failed") : !bucket ? no("Bucket not found") : { data: [...files.keys()].filter((f) => f.startsWith(`${dir}/`)).map((f) => ({ name: f.slice(dir.length + 1) })), error: null }),
        remove: async (ps: string[]) => { ps.forEach((p) => files.delete(p)); return { data: [], error: null }; },
      }),
    },
  }),
}));

const row = (id: string, name: string, city: string, phone: string, site = "", email = "") => [id, name, city, "77001", city === "Waco" ? 31.5 : 29.76, city === "Waco" ? -97.1 : -95.36, phone, site, email, "", ""];
const MADE = {
  why: null, total: 4, made_of: [["plumbing", 3], ["contractor", 1]],
  index: { release: "2026-12-16.0", built: "2026-12-23", total: 4, states: { TX: { count: 4, box: [29, -96, 30, -95] } }, cities: { "houston|TX": [29.76, -95.36, 3], "waco|TX": [31.5, -97.1, 1] } },
  states: { TX: [row("a", "Bayou Plumbing", "Houston", "(713) 555-0101", "https://bayou.test", "info@bayou.test"), row("b", "Smith Mechanical", "Houston", "(713) 555-0102"), row("c", "Waco Drain", "Waco", "(254) 555-0103"), row("bad", "Bad Link", "Houston", "", "javascript:alert(1)")] },
};
/** A zip like GitHub's, with the sizes only in its table of contents. */
function zip(body: Buffer, method = 8): Buffer {
  const data = method === 8 ? deflateRawSync(body) : body, name = Buffer.from("list.json.gz");
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 6); local.writeUInt16LE(method, 8); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(method, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(body.length, 24); central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}

type Run = { id: number; display_title: string; status: string; conclusion: string | null; created_at: string };
let runs: Run[] = [];
let made: unknown = MADE;
let refuse = 0;
const asked: Array<{ url: string; body: { ref: string; inputs: Record<string, string> } | null; auth: string | null }> = [];
beforeEach(() => {
  files.clear(); bucket = false; down = false; runs = []; made = MADE; refuse = 0; asked.length = 0;
  vi.stubEnv("GITHUB_LISTS_TOKEN", "test-key");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    asked.push({ url, body, auth: new Headers(init?.headers).get("authorization") });
    if (refuse) return new Response("no", { status: refuse });
    if (url.endsWith("/dispatches")) { runs.unshift({ id: runs.length + 1, display_title: `Company list ${body.inputs.id}`, status: "in_progress", conclusion: null, created_at: new Date().toISOString() }); return new Response(null, { status: 204 }); }
    if (url.includes("/runs?")) return Response.json({ workflow_runs: runs });
    if (url.endsWith("/artifacts")) return Response.json({ artifacts: [{ id: 9, name: "company-list", expired: false, size_in_bytes: 500 }] });
    if (url.endsWith("/artifacts/9/zip")) return new Response(new Uint8Array(zip(gzipSync(JSON.stringify(made)))));
    throw new Error(`unexpected ${url}`);
  }));
});
const start = (kind = "plumbers", place = "TX", word = "") => startList({ kind, place, word }, "me@enqor.test");
const only = async () => (await allLists())[0];
const finishRun = (conclusion = "success") => { runs[0] = { ...runs[0], status: "completed", conclusion }; };
async function keptList(): Promise<CompanyList> {
  await start(); finishRun(); await checkLists(await allLists());
  return (await keepList((await only()).id))!;
}

describe("starting a list", () => {
  it("starts one job on GitHub with only the type and the place", async () => {
    expect(await start()).toMatchObject({ ok: true });
    const l = await only();
    expect(l).toMatchObject({ status: "running", label: "Plumbers", place: "TX" });
    const sent = asked.find((a) => a.url.endsWith("/dispatches"))!;
    expect(sent.url).toBe("https://api.github.com/repos/Meargteame/ENQOR/actions/workflows/company-list.yml/dispatches");
    expect(sent.body).toEqual({ ref: "main", inputs: { id: l.id, kind: "plumbers", word: "", place: "TX" } });
  });
  it("won't start a second one while the first is going, even with the first one gone from the page", async () => {
    await start();
    expect((await start("roofers")).text).toContain("still being made");
    await dropList((await only()).id);
    expect((await start("roofers")).text).toContain("still being made");
    expect(asked.filter((a) => a.url.endsWith("/dispatches"))).toHaveLength(1);
  });
  it("stops at the day's limit, by GitHub's own count", async () => {
    runs = Array.from({ length: RUNS_A_DAY }, (_, i) => ({ id: i, display_title: "x", status: "completed", conclusion: "success", created_at: new Date(Date.now() - 3600_000).toISOString() }));
    expect((await start()).ok).toBe(false);
    runs = runs.map((r) => ({ ...r, created_at: new Date(Date.now() - 25 * 3600_000).toISOString() }));
    expect((await start()).ok).toBe(true);
  });
  it("takes a business type of your own, and nothing that isn't words", async () => {
    for (const w of ["x", "a; rm -rf /", "$(id)", "dogs\n'--", "a".repeat(41)]) expect((await start("word", "US", w)).ok).toBe(false);
    expect((await start("word", "ZZ", "dog groomer")).ok).toBe(false);
    expect((await start("nonsense")).ok).toBe(false);
    expect(asked).toHaveLength(0);
    expect((await start("word", "US", "Dog groomers")).ok).toBe(true);
    expect(await only()).toMatchObject({ kind: "word", word: "dog groomers", label: "Dog groomers" });
  });
  it("says what's wrong with the key and leaves nothing behind", async () => {
    refuse = 401;
    expect((await start()).text).toContain("GITHUB_LISTS_TOKEN");
    refuse = 404;
    expect((await start()).text).toContain("Read and write");
    expect(await allLists()).toEqual([]);
    vi.stubEnv("GITHUB_LISTS_TOKEN", "");
    expect((await start()).text).toContain("Set up");
  });
});

describe("a finished list", () => {
  it("is shown with what's in it before it's kept, and without links that aren't web pages", async () => {
    await start();
    expect(await checkLists(await allLists())).toBe(false);
    finishRun();
    expect(await checkLists(await allLists())).toBe(true);
    const l = await only();
    expect(l).toMatchObject({ status: "found", total: 3, counts: { email: 1, phone: 3, website: 1 }, made_of: [["plumbing", 3], ["contractor", 1]] });
    expect(l.sample).toContainEqual({ name: "Waco Drain", city: "Waco, TX" });
    expect(JSON.stringify([...files.values()].map(String))).not.toContain("javascript:");
  });
  it("opens in Find companies with its own filters and counts, and leaves the first list alone", async () => {
    const l = await keptList();
    const dir = (await listPlace(l))!;
    expect(dir).toBe(listDir(l.id));
    const all = await browse({}, dir);
    expect(all.where).toBe("in Texas");
    expect(all.counts).toEqual({ all: 3, email: 1, phone: 3, website: 1, nosite: 2, facebook: 0 });
    expect(all.results[0].name).toBe("Bayou Plumbing");
    expect((await browse({ city: "houston|TX", has: ["nosite"] }, dir)).results.map((r) => r.name)).toEqual(["Smith Mechanical"]);
    // Asking for plumbers on the plumbers list means all of them, and never goes to another service.
    vi.stubEnv("TOMTOM_API_KEY", "x");
    expect((await browse({ q: "plumbers in Houston, TX" }, dir)).total).toBe(2);
    expect((await browse({ q: "bakery in Houston, TX" }, dir)).total).toBe(0);
    expect(stateOptions(dir)).toEqual([{ value: "TX", label: "Texas", count: 3 }]);
    expect(cityOptions("TX", undefined, dir).map((c) => c.label)).toEqual(["Houston", "Waco"]);
    expect(directoryInfo()?.named).toBeUndefined();
    expect(isAdded(undefined)).toBe(false);
  });
  it.each([
    ["too_many", { ...MADE, why: "too_many", total: 293196, index: null, states: {} }, "293,196"],
    ["none", { ...MADE, why: "none", total: 0, index: null, states: {} }, "Nothing found"],
  ])("says so when there are %s", async (_, m, says) => {
    made = m;
    await start(); finishRun(); await checkLists(await allLists());
    expect(await only()).toMatchObject({ status: "failed", why: expect.stringContaining(says) });
  });
  it("says so when the job fails, never starts or can't be read", async () => {
    await start(); finishRun("failure"); await checkLists(await allLists());
    expect((await only()).why).toContain("stopped");
    files.clear(); runs = [];
    await start(); runs = [];
    const l = { ...(await only()), created_at: new Date(Date.now() - 6 * 60_000).toISOString() };
    await checkLists([l]);
    expect((await getList(l.id))!.why).toContain("never started");
    files.clear(); made = "nonsense";
    await start(); finishRun(); await checkLists(await allLists());
    expect((await only()).status).toBe("failed");
  });
  it("isn't brought back by a late check after it was removed", async () => {
    await start(); const before = await allLists(); finishRun();
    await dropList(before[0].id);
    await checkLists(before);
    expect(await allLists()).toEqual([]);
  });
});

describe("keeping lists", () => {
  it("keeps the old copy until the newer one is accepted, then replaces it", async () => {
    const old = await keptList();
    await startList({ kind: old.kind, place: old.place, replaces: old.id }, "me@enqor.test");
    finishRun(); await checkLists(await allLists());
    const fresh = (await allLists()).find((l) => l.status === "found")!;
    expect(await getList(old.id)).toMatchObject({ status: "kept" });
    await keepList(fresh.id);
    expect((await allLists()).map((l) => l.id)).toEqual([fresh.id]);
    expect([...files.keys()].some((f) => f.includes(old.id))).toBe(false);
  });
  it("removes both files, and doesn't take an id that isn't one", async () => {
    const l = await keptList();
    await dropList("../about");
    expect(files.size).toBe(2);
    await dropList(l.id);
    expect(files.size).toBe(0);
    expect(await getList("../../x")).toBeNull();
  });
  it("tells an outage apart from having no lists", async () => {
    expect(await allLists()).toEqual([]);
    down = true;
    await expect(allLists()).rejects.toThrow("Could not read the lists");
  });
});

describe("the pieces", () => {
  it("reads a zip stored or squeezed, and refuses junk or too much", () => {
    const body = Buffer.from("hello");
    expect(firstFile(zip(body), 100)?.toString()).toBe("hello");
    expect(firstFile(zip(body, 0), 100)?.toString()).toBe("hello");
    expect(firstFile(zip(Buffer.alloc(5000)), 100)).toBeNull();
    expect(firstFile(Buffer.from("not a zip at all, sorry about that"), 100)).toBeNull();
  });
  it("has usable words for every kind", () => {
    for (const k of KINDS) { expect(() => new RegExp(k.words, "i")).not.toThrow(); expect(k.categories.length).toBeGreaterThan(0); expect(JSON.stringify([k.categories, k.name])).not.toContain("'"); }
    expect(new Set(KINDS.map((k) => k.key)).size).toBe(KINDS.length);
    expect(listTitle({ label: "Plumbers", place: "US" })).toBe("Plumbers, US");
  });
  it("marks where a company came from, for the email writer", () => {
    expect(listSource()).toBe("Find companies");
    expect(otherTrade(listSource("Dentists"))).toBe("Dentists");
    expect(otherTrade("Find companies")).toBeNull();
    expect(otherTrade("Google Maps")).toBeNull();
  });
});
