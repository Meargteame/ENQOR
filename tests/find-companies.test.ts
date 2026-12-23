import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { browse, cityOptions, stateOptions } from "@/lib/sales/browse";
import { linksFromNotes, mergeNotes, notesFromLinks, safeUrl, sameLead } from "@/lib/sales/contact";
import { cityKey, looksRight, miles, resolvePlace, searchDirectory, type DirectoryRow } from "@/lib/sales/directory";
import { pickEmail } from "@/lib/sales/emails";
import { LIST_PAGE, mergePlaces, searchPlaces, type PlaceResult } from "@/lib/sales/places";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async (h: string) => [{ address: h === "inside.test" ? "10.0.0.5" : "93.184.216.34" }]) }));
vi.mock("@/app/(crm)/crm/actions", () => ({ addAllPlacesAction: vi.fn() }));

const row = (id: string, name: string, city: string, lat: number, lon: number, x: { phone?: string; site?: string; email?: string; fb?: string; zip?: string } = {}): DirectoryRow =>
  [id, name, city, x.zip ?? "", lat, lon, x.phone ?? "", x.site ?? "", x.email ?? "", x.fb ?? "", ""];
let dir = "";
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "hvac-"));
  const put = (f: string, d: unknown) => writeFileSync(path.join(dir, `${f}.json.gz`), gzipSync(JSON.stringify(d)));
  const mo = [row("m1", "KC Heating & Cooling", "Kansas City", 39.1, -94.58, { phone: "(816) 555-0100", site: "https://kcheat.com", zip: "64105" }), row("m2", "Gateway Furnace", "St. Louis", 38.63, -90.2, { phone: "(314) 555-0101" })];
  const ks = [row("k1", "Prairie Air", "Kansas City", 39.11, -94.63, { phone: "(913) 555-0102", site: "https://prairieair.com", email: "info@prairieair.com" }), row("k2", "Far West HVAC", "Dodge City", 37.75, -100.02, { phone: "(620) 555-0103" })];
  const tx = Array.from({ length: 30 }, (_, i) => row(`t${i}`, `Austin Air ${i}`, "Austin", 30.27, -97.74, { phone: `(512) 555-01${String(i).padStart(2, "0")}`, ...(i % 3 ? { site: `https://a${i}.com` } : {}) }));
  put("MO", mo); put("KS", ks); put("TX", tx);
  const box = (r: DirectoryRow[]) => [Math.min(...r.map((x) => x[4])), Math.min(...r.map((x) => x[5])), Math.max(...r.map((x) => x[4])), Math.max(...r.map((x) => x[5]))];
  put("index", {
    release: "2026-12-16.0", built: "2026-12-22", total: 34,
    states: { MO: { count: 2, box: box(mo) }, KS: { count: 2, box: box(ks) }, TX: { count: 30, box: box(tx) } },
    cities: { "kansas city|MO": [39.1, -94.58, 50], "kansas city|KS": [39.11, -94.63, 9], "saint louis|MO": [38.63, -90.2, 1], "austin|TX": [30.27, -97.74, 30] },
  });
});
beforeEach(() => { delete process.env.TOMTOM_API_KEY; delete process.env.GOOGLE_PLACES_API_KEY; });
afterEach(() => vi.unstubAllGlobals());

describe("finding a place", () => {
  it("reads a city and state however it's typed", () => {
    for (const q of ["Austin, TX", "austin tx", "Austin Texas", "Austin", "Austin, TX, USA"]) expect(resolvePlace(q, dir)).toMatchObject({ state: "TX", at: [30.27, -97.74] });
    expect(resolvePlace("St Louis, MO", dir)?.at).toEqual([38.63, -90.2]);
    expect(resolvePlace("Kansas City", dir)?.state).toBe("MO"); // the bigger one
    expect(resolvePlace("Kansas City, KS", dir)?.state).toBe("KS");
    expect(resolvePlace("64105", dir)).toMatchObject({ state: "MO", at: [39.1, -94.58] });
    expect(resolvePlace("Texas", dir)).toMatchObject({ state: "TX", at: null });
    expect(resolvePlace("Nowhereville", dir)).toBeNull();
    expect(cityKey("Ft. Worth")).toBe("fort worth");
  });
  it("measures miles and looks across a state line", () => {
    expect(miles(30.2672, -97.7431, 29.4241, -98.4936)).toBeGreaterThan(70);
    expect(searchDirectory(resolvePlace("Kansas City, MO", dir)!, "", dir).map((h) => h.row[0])).toEqual(["k1", "m1"]); // email first
    expect(searchDirectory(resolvePlace("Missouri", dir)!, "furnace", dir).map((h) => h.row[0])).toEqual(["m2"]);
  });
});

describe("search", () => {
  it("needs no key, counts everything and pages through it", async () => {
    const first = await searchPlaces("HVAC in Austin, TX", undefined, "any", dir);
    expect(first).toMatchObject({ total: 30, place: "Austin, TX", radius: 25, next: String(LIST_PAGE) });
    expect(first.results[0]).toMatchObject({ city: "Austin", state: "TX", address: "Austin, TX" });
    const second = await searchPlaces("Austin, TX", first.next!, "any", dir);
    expect(second.results).toHaveLength(30 - LIST_PAGE);
    expect(second.next).toBeNull();
  });
  it("filters by website and explains a place it can't find", async () => {
    expect((await searchPlaces("Austin, TX", undefined, "without", dir)).total).toBe(10);
    expect((await searchPlaces("Austin, TX", undefined, "with", dir)).total).toBe(20);
    expect((await searchPlaces("HVAC in Atlantis", undefined, "any", dir)).error).toMatch(/Atlantis/);
    expect((await searchPlaces("HVAC", undefined, "any", dir)).error).toMatch(/city/i);
  });
  it("adds TomTom's companies without repeating any, and still works when TomTom fails", async () => {
    process.env.TOMTOM_API_KEY = "k";
    const poi = (id: string, name: string, phone: string, url?: string) => ({ id, poi: { name, phone, url }, address: { municipality: "Kansas City", countrySubdivisionCode: "MO" } });
    const fetchMock = vi.fn(async (u: string) => Response.json(u.includes("/geocode/") ? { results: [{ position: { lat: 39.1, lon: -94.58 } }] } : { results: [poi("1", "K.C. Heating and Cooling Inc", "+1 816-555-0100"), poi("2", "Brand New Air", "+1 816-555-0199", "newair.com")] }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await searchPlaces("Kansas City, MO", undefined, "any", dir);
    expect(r.results.map((p) => p.name)).toEqual(["Prairie Air", "KC Heating & Cooling", "Brand New Air"]);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect((await searchPlaces("St Louis, MO", undefined, "any", dir)).total).toBe(1);
  });
  it("without the list it still uses TomTom, and says so when there's neither", async () => {
    expect((await searchPlaces("HVAC in Austin, TX", undefined, "any", "/nowhere")).error).toBe("not-configured");
    process.env.TOMTOM_API_KEY = "k";
    const f = vi.fn(async (u: string) => Response.json(u.includes("/geocode/Austin") ? { results: [{ position: { lat: 30, lon: -97 } }] } : { results: [{ id: "1", poi: { name: "Cool Air" }, address: {} }] }));
    vi.stubGlobal("fetch", f);
    expect((await searchPlaces("Austin, TX", undefined, "any", "/nowhere")).results.map((p) => p.name)).toEqual(["Cool Air"]);
    expect(f.mock.calls.some(([u]) => u.includes("poiSearch/HVAC"))).toBe(true);
  });
  it("fills gaps from the copy it drops", () => {
    const p = (o: Partial<PlaceResult>): PlaceResult => ({ place_id: "x", name: "Cool Air", address: "", phone: null, website: null, reviews: null, rating: null, city: "Austin", state: "TX", ...o });
    expect(mergePlaces([[p({ place_id: "1", phone: "(512) 555-0100" })], [p({ place_id: "2", website: "https://coolair.com" })]])).toMatchObject([{ place_id: "1", phone: "(512) 555-0100", website: "https://coolair.com" }]);
    expect(mergePlaces([[p({ place_id: "1" }), p({ place_id: "2", city: "Dallas" })]])).toHaveLength(2);
  });
});

describe("the ready list and its filters", () => {
  const names = async (f: Parameters<typeof browse>[0]) => (await browse(f, dir)).results.map((p) => p.name).sort();
  it("opens on companies easiest to reach, with no search", async () => {
    const r = await browse({}, dir);
    expect(r).toMatchObject({ total: 34, where: "in the US", counts: { all: 34, phone: 34, email: 1, website: 22, nosite: 12, facebook: 0 } });
    expect(r.results).toHaveLength(24);
    expect(r.results[0].name).toBe("Prairie Air"); // the only one with an email
    expect((await browse({}, dir)).results.map((p) => p.place_id)).toEqual(r.results.map((p) => p.place_id));
  });
  it("walks the whole list once, even while companies are being added", async () => {
    const first = await browse({ state: "TX" }, dir);
    const added = first.results.slice(0, 5).map((p) => ({ name: p.name, state: p.state, place_id: p.place_id, phone: p.phone }));
    const second = await browse({ state: "TX", from: Number(first.next), inCrm: added }, dir);
    expect(new Set([...first.results, ...second.results].map((p) => p.place_id)).size).toBe(30);
    expect(second.next).toBeNull();
    expect(await browse({ state: "TX", inCrm: added }, dir)).toMatchObject({ total: 25, hidden: 5 });
    expect(await browse({ state: "TX", inCrm: added, showKnown: true }, dir)).toMatchObject({ total: 30, hidden: 0 });
  });
  it("filters by state, city, area code and a place with everything around it", async () => {
    expect(await names({ state: "KS" })).toEqual(["Far West HVAC", "Prairie Air"]);
    expect(await names({ city: "kansas city|KS" })).toEqual(["Prairie Air"]);
    expect(await browse({ city: "saint louis|MO" }, dir)).toMatchObject({ total: 1, where: "in St. Louis, MO" });
    expect(await names({ q: "816" })).toEqual(["KC Heating & Cooling"]);
    expect(await browse({ q: "Kansas City, MO" }, dir)).toMatchObject({ total: 2, where: "within 25 miles of Kansas City, MO" });
    expect((await browse({ q: "Atlantis" }, dir)).error).toMatch(/Atlantis/);
  });
  it("filters by what a company has, while the counts keep describing the place", async () => {
    const r = await browse({ state: "TX", has: ["website"] }, dir);
    expect(r).toMatchObject({ total: 20, counts: { all: 30, website: 20, nosite: 10 } });
    expect(r.results.every((p) => p.website)).toBe(true);
    expect((await browse({ has: ["email", "website"] }, dir)).total).toBe(1);
    expect((await browse({ has: ["facebook"] }, dir)).total).toBe(0);
  });
  it("orders by name or distance and shows as many as asked", async () => {
    const byName = await browse({ sort: "name", size: 100 }, dir);
    expect(byName.results).toHaveLength(34);
    expect(byName.results[0].name).toBe("Austin Air 0");
    expect((await browse({ q: "Kansas City, MO", sort: "near" }, dir)).results.map((p) => p.name)).toEqual(["KC Heating & Cooling", "Prairie Air"]);
  });
  it("leaves out what's in the CRM by phone, email, or name in the same state", async () => {
    expect(await names({ state: "KS", inCrm: [{ name: "x", phone: "+1 620-555-0103" }] })).toEqual(["Prairie Air"]);
    expect(await names({ state: "KS", inCrm: [{ name: "x", email: "INFO@prairieair.com" }] })).toEqual(["Far West HVAC"]);
    expect(await names({ state: "KS", inCrm: [{ name: "prairie air", state: "OH" }] })).toEqual(["Far West HVAC", "Prairie Air"]);
    expect(await names({ state: "KS", inCrm: [{ name: "prairie air", state: "KS" }] })).toEqual(["Far West HVAC"]);
  });
  it("lists places with how many companies each has", () => {
    expect(stateOptions(dir)).toEqual([{ value: "KS", label: "Kansas", count: 2 }, { value: "MO", label: "Missouri", count: 2 }, { value: "TX", label: "Texas", count: 30 }]);
    expect(cityOptions(undefined, undefined, dir)[0]).toEqual({ value: "austin|TX", label: "Austin, TX", count: 30 });
    expect(cityOptions("KS", "kansas city|KS", dir, 1).map((c) => c.label)).toEqual(["Kansas City", "Dodge City"]); // the one picked is kept
  });
  it("makes each count a link that switches its filter", async () => {
    const { CountTiles } = await import("@/app/(crm)/crm/_components/find-filters");
    const counts = { all: 61305, email: 9000, phone: 60000, website: 45000, nosite: 16305, facebook: 100 };
    const html = renderToStaticMarkup(createElement(CountTiles, { counts, has: ["website"], href: (h) => `/x?has=${h.join(",")}` }));
    for (const s of ["61,305", "Website ✓", "/x?has=website,email", 'href="/x?has=nosite"', 'href="/x?has="', "under 1%"]) expect(html).toContain(s);
  });
  it("puts home heating and cooling ahead of other trades", () => {
    for (const n of ["Cool Air HVAC", "Smith Heating & Cooling", "Bob's A/C", "Climate Wizards"]) expect(looksRight(n)).toBe(true);
    for (const n of ["Air Duct Cleaning Mckinney", "Day & Nite Heating Oil", "Pride Services", "Commercial Air Systems"]) expect(looksRight(n)).toBe(false);
  });
});

describe("contact details kept in notes", () => {
  const links = { form: "https://a.com/contact", whatsapp: "https://wa.me/15125550100", facebook: null, photo: "https://a.com/p.jpg", open24: true };
  it("round-trips, and never touches what's written by hand", () => {
    expect(linksFromNotes(notesFromLinks(links))).toEqual({ form: links.form, whatsapp: links.whatsapp, photo: links.photo, open24: true });
    const merged = mergeNotes("Spoke to Mike.\nContact form: https://mine.com/", links)!;
    expect(merged).toContain("Spoke to Mike.");
    expect(linksFromNotes(merged).form).toBe("https://mine.com/");
    expect(mergeNotes(merged, links)).toBe(merged);
    expect(mergeNotes(null, {})).toBeNull();
  });
  it("keeps only web links", () => {
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("https://u:p@a.com")).toBeNull();
    expect(linksFromNotes("Photo: javascript:alert(1)")).toEqual({});
  });
  it("knows a company it already has, but not every company with the same name", () => {
    expect(sameLead({ name: "Comfort Air", state: "TX" }, { name: "comfort air", state: "TX" })).toBe(true);
    expect(sameLead({ name: "Comfort Air", state: "TX" }, { name: "Comfort Air", state: "OH" })).toBe(false);
    expect(sameLead({ name: "A", phone: "+1 512-555-0100" }, { name: "B", phone: "(512) 555-0100" })).toBe(true);
    expect(sameLead({ name: "A", email: null, phone: null }, { name: "B", email: null, phone: null })).toBe(false);
  });
});

describe("reading a company's website", () => {
  it("doesn't pick the web designer's address", () => {
    expect(pickEmail(["hello@webagency.io"], "https://desertair.com")).toBeNull();
    expect(pickEmail(["hello@webagency.io", "desertair@gmail.com"], "https://desertair.com")).toBe("desertair@gmail.com");
    expect(pickEmail(["info@desertairhvac.com"], "https://desertair.com")).toBe("info@desertairhvac.com");
  });
  it("finds WhatsApp only from a chat link, and real social pages only", async () => {
    const { socialLinks } = await import("@/lib/sales/website");
    expect(socialLinks('<a href="tel:5125550100">Call</a> WhatsApp 512 555 0100').whatsapp).toBeNull();
    expect(socialLinks('<a href="https://api.whatsapp.com/send?phone=15125550100&amp;text=hi">x</a>').whatsapp).toBe("https://wa.me/15125550100");
    expect(socialLinks('<a href="https://www.facebook.com/sharer/sharer.php?u=x">s</a><a href="https://facebook.com/coolair">f</a><a href=\'https://www.instagram.com/cool.air/\'>i</a>')).toMatchObject({ facebook: "https://www.facebook.com/coolair", instagram: "https://www.instagram.com/cool.air/" });
  });
  it("tells a contact form from a search box or sign-in", async () => {
    const { hasContactForm } = await import("@/lib/sales/website");
    expect(hasContactForm('<form><input type="search"></form>')).toBe(false);
    expect(hasContactForm('<form><input type="email"><input type="password"></form>')).toBe(false);
    expect(hasContactForm('<form><input name="your-email"><textarea></textarea></form>')).toBe(true);
  });
  it("picks a picture and 24/7 claims, not 'we reply within 24 hours'", async () => {
    const { sitePhoto, saysOpen24, sitePhone } = await import("@/lib/sales/website");
    expect(sitePhoto('<meta content="/van.jpg?a=1&amp;b=2" property="og:image">', "https://a.com/x")).toBe("https://a.com/van.jpg?a=1&b=2");
    expect(sitePhoto('<img class="site-logo" src="logo.png">', "https://a.com/")).toBe("https://a.com/logo.png");
    expect(sitePhoto('<img src="logo.svg" alt="logo">', "https://a.com/")).toBeNull();
    expect(saysOpen24("<p>24/7 emergency service</p>")).toBe(true);
    expect(saysOpen24("<p>We reply within 24 hours</p><script>x='24/7'</script>")).toBe(false);
    expect(sitePhone('<a href="tel:+1-512-555-0100">')).toBe("(512) 555-0100");
  });
  it("follows robots.txt", async () => {
    const { robotsAllows } = await import("@/lib/sales/website");
    const txt = "User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\nAllow: /private/contact\nDisallow: /*.pdf$";
    expect(robotsAllows(txt, "/")).toBe(true);
    expect(robotsAllows(txt, "/private/x")).toBe(false);
    expect(robotsAllows(txt, "/private/contact")).toBe(true);
    expect(robotsAllows(txt, "/a.pdf")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /", "/")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow:", "/")).toBe(true);
    expect(robotsAllows("User-agent: *\nDisallow: /\n\nUser-agent: EnqorBot\nDisallow: /x", "/")).toBe(true);
  });

  const web = (pages: Record<string, string | Response>) => {
    const f = vi.fn(async (u: URL | string) => {
      const key = String(u).replace(/\/$/, "");
      const p = pages[key];
      return p instanceof Response ? p : p === undefined ? new Response("", { status: 404 }) : new Response(p, { headers: { "content-type": key.endsWith(".txt") ? "text/plain" : "text/html" } });
    });
    vi.stubGlobal("fetch", f);
    return f;
  };
  it("goes from the home page to the contact page and says who it is", async () => {
    const { readWebsite } = await import("@/lib/sales/website");
    const f = web({
      "https://one.test": '<meta property="og:image" content="https://one.test/team.jpg"><a href="/contact-us">Contact</a><a href="tel:5125550100">Call</a> 24/7 service',
      "https://one.test/contact-us": '<form><input type="email"><textarea></textarea></form><a href="mailto:office@one.test">Email</a><a href="https://wa.me/15125550100">WhatsApp</a>',
    });
    expect(await readWebsite("one.test")).toMatchObject({ ok: true, email: "office@one.test", phone: "(512) 555-0100", form: "https://one.test/contact-us", whatsapp: "https://wa.me/15125550100", photo: "https://one.test/team.jpg", open24: true });
    expect((f.mock.calls as unknown as Array<[URL, RequestInit]>).every(([, i]) => /EnqorBot/.test((i.headers as Record<string, string>)["User-Agent"]))).toBe(true);
    const calls = f.mock.calls.length;
    await readWebsite("one.test");
    expect(f.mock.calls.length).toBe(calls); // remembered
  });
  it("leaves a site alone when robots.txt says so, or can't be read", async () => {
    const { readWebsite } = await import("@/lib/sales/website");
    const f = web({ "https://two.test": "info@two.test", "https://two.test/robots.txt": "User-agent: *\nDisallow: /" });
    expect(await readWebsite("https://two.test")).toMatchObject({ ok: false, why: "robots" });
    expect(f.mock.calls.map(([u]) => String(u))).toEqual(["https://two.test/robots.txt"]);
    web({ "https://three.test": "info@three.test", "https://three.test/robots.txt": new Response("", { status: 503 }) });
    expect(await readWebsite("https://three.test")).toMatchObject({ ok: false, why: "down" });
  });
  it("tries the other form of an address that no longer answers, but not one that refuses", async () => {
    const { readWebsite } = await import("@/lib/sales/website");
    web({ "https://www.five.test": "info@five.test" });
    expect((await readWebsite("http://five.test")).email).toBe("info@five.test");
    const f = web({ "https://six.test": new Response("", { status: 403 }), "http://www.six.test": "info@six.test" });
    expect(await readWebsite("https://six.test")).toMatchObject({ ok: false, why: "refused" });
    expect(f.mock.calls.some(([u]) => String(u).includes("www.six"))).toBe(false);
  });
  it("never opens a private address, directly or after a redirect", async () => {
    const { readWebsite, fetchPhoto } = await import("@/lib/sales/website");
    const f = web({ "https://four.test": new Response("", { status: 302, headers: { location: "http://inside.test/admin" } }) });
    expect((await readWebsite("https://four.test")).ok).toBe(false);
    expect((await readWebsite("http://127.0.0.1/")).ok).toBe(false);
    expect((await readWebsite("http://public.test:8080/")).ok).toBe(false);
    expect(await fetchPhoto("http://inside.test/a.png")).toBeNull();
    expect(f.mock.calls.some(([u]) => /inside|127|8080/.test(String(u)))).toBe(false);
  });
  it("passes on pictures only", async () => {
    const { fetchPhoto } = await import("@/lib/sales/website");
    const img = (type: string) => new Response("x", { headers: { "content-type": type } });
    web({ "https://p.test/a.jpg": img("image/jpeg"), "https://p.test/b.svg": img("image/svg+xml"), "https://p.test/c": img("text/html") });
    expect((await fetchPhoto("https://p.test/a.jpg"))?.type).toBe("image/jpeg");
    expect(await fetchPhoto("https://p.test/b.svg")).toBeNull();
    expect(await fetchPhoto("https://p.test/c")).toBeNull();
  });
});

describe("results on the page", () => {
  it("shows every way to reach a company, and no WhatsApp unless it's listed", async () => {
    const { FindResults, combine, toAdd } = await import("@/app/(crm)/crm/_components/find-results");
    const p = { place_id: "ov:1", name: "Cool Air", address: "Austin, TX 78701", phone: "(512) 555-0100", website: "https://coolair.com", reviews: null, rating: null, city: "Austin", state: "TX", email: "info@coolair.com", facebook: "https://www.facebook.com/coolair", instagram: null, miles: 3.2, have: null };
    const html = renderToStaticMarkup(createElement(FindResults, { rows: [p, { ...p, place_id: "ov:2", name: "No Site", website: null, email: null, facebook: null, have: "abc" }], more: "/crm/find?q=Austin&page=24", summary: "1–2 of 30." }));
    for (const s of ["tel:5125550100", "mailto:info@coolair.com", "Website ↗", "Facebook ↗", "3 mi away", "No website", "In CRM ✓", "More results"]) expect(html).toContain(s);
    expect(html).not.toContain("WhatsApp");
    const many = renderToStaticMarkup(createElement(FindResults, { rows: Array.from({ length: 100 }, (_, i) => ({ ...p, place_id: `x${i}` })), more: "/crm/find?page=50", summary: "100 results." }));
    expect(many.match(/tel:/g)).toHaveLength(24);
    expect(many).toContain("Show more");
    const site = { ok: true, why: null, email: "office@coolair.com", phone: "(512) 555-0199", form: "https://coolair.com/contact", facebook: null, instagram: null, whatsapp: null, photo: "https://coolair.com/v.jpg", open24: true };
    expect(combine(p, site)).toMatchObject({ email: "office@coolair.com", phone: "(512) 555-0100", links: { form: site.form, facebook: p.facebook, photo: site.photo, open24: true } });
    expect(toAdd({ p, site, ...combine(p, site) })).toMatchObject({ name: "Cool Air", email: "office@coolair.com", form: site.form, photo: site.photo, open24: true, read: true });
    expect(toAdd({ p, site: "reading", ...combine(p, "reading") })).toMatchObject({ email: "info@coolair.com", read: false });
  });
});
