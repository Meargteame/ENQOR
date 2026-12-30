/** The "Text us" button (public/widget.js): what it accepts, and that signed-out visitors can load it. */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { runInNewContext } from "node:vm";

const code = readFileSync("public/widget.js", "utf8");

/** Just enough of a web page to run the script in. */
function page(attrs: Record<string, string>, extra: { search?: string; [k: string]: unknown } = {}) {
  type El = { tag: string; attrs: Record<string, string>; kids: El[]; on: Record<string, (e?: unknown) => void>; [k: string]: unknown };
  const make = (tag: string): El => {
    const el: El = {
      tag, attrs: {}, kids: [], on: {}, hidden: false,
      setAttribute: (k: string, v: string) => void (el.attrs[k] = v),
      appendChild: (c: El) => void el.kids.push(c),
      insertBefore: (c: El) => void el.kids.unshift(c),
      addEventListener: (t: string, f: () => void) => void (el.on[t] = f),
      focus: () => undefined,
      attachShadow: () => el,
    };
    return el;
  };
  const body = make("body");
  const window: Record<string, unknown> = {};
  runInNewContext(code, {
    window, URL, location: { href: "https://riverahvac.com/", search: extra.search ?? "" }, encodeURIComponent, ...extra,
    document: { currentScript: { src: "https://www.enqor.site/widget.js", getAttribute: (k: string) => attrs[k] ?? null }, querySelector: () => null, createElement: make, createTextNode: (t: string) => ({ tag: "#text", text: t }), body, addEventListener: () => undefined },
  });
  return { host: body.kids[0], window };
}

describe("Text us button", () => {
  it("opens the business's form from ENQOR, only once someone presses it", () => {
    const { host } = page({ "data-key": "abcdef123456", "data-label": "Get help", "data-color": "#0b5cff" });
    const [style, open, panel] = host!.kids as unknown as [Record<string, unknown>, { on: Record<string, () => void>; kids: Array<{ text?: string }> }, { hidden: boolean; kids: Array<Record<string, unknown>> }];
    expect(String(style.textContent)).toContain("background:#0b5cff;color:#ffffff");
    expect(open.kids[0]!.text).toBe("Get help");
    expect(panel.kids.some((k) => k.tag === "iframe")).toBe(false);
    open.on.click!();
    expect(panel.hidden).toBe(false);
    expect(panel.kids.find((k) => k.tag === "iframe")?.src).toBe("https://www.enqor.site/f/abcdef123456?embed=1");
  });

  it("tells the form which ad the visitor came from, on later pages of the visit too", () => {
    const kept = new Map<string, string>();
    const sessionStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    const src = (search: string, storage: unknown = sessionStorage) => {
      const kids = page({ "data-key": "abcdef123456" }, { search, URLSearchParams, sessionStorage: storage }).host!.kids as unknown as [unknown, { on: { click: () => void } }, { kids: Array<{ tag: string; src?: string }> }];
      kids[1].on.click();
      return new URL(kids[2].kids.find((k) => k.tag === "iframe")!.src!).searchParams;
    };
    expect(src("").get("utm_source")).toBeNull();
    const landed = src("?utm_source=google&utm_campaign=spring&gclid=SECRET-ID&email=dana@example.com");
    expect([landed.get("utm_source"), landed.get("utm_campaign"), landed.get("gclid"), landed.get("email"), landed.get("embed")]).toEqual(["google", "spring", "1", null, "1"]);
    expect(src("?page=2").get("utm_campaign")).toBe("spring");
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(src("?utm_source=yelp", blocked).get("utm_source")).toBe("yelp");
    expect(src("", blocked).get("embed")).toBe("1");
  });

  it("does nothing without a real key, and ignores a color that isn't one", () => {
    expect(page({}).host).toBeUndefined();
    expect(page({ "data-key": "../../evil" }).host).toBeUndefined();
    const { host } = page({ "data-key": "abcdef123456", "data-color": "red;}body{display:none" });
    expect(String((host!.kids[0] as Record<string, unknown>).textContent)).not.toContain("display:none}body");
    expect(String((host!.kids[0] as Record<string, unknown>).textContent)).toContain("background:#1e1e1e");
  });

  it("is served to visitors who aren't signed in", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "k");
    vi.doMock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }));
    const { middleware } = await import("@/middleware");
    const { NextRequest } = await import("next/server");
    expect((await middleware(new NextRequest("https://www.enqor.site/widget.js"))).headers.get("location")).toBeNull();
    expect((await middleware(new NextRequest("https://www.enqor.site/settings"))).headers.get("location")).toContain("/login");
    vi.unstubAllEnvs();
  });
});
