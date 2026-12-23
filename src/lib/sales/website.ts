/**
 * Reads a company's own website (home page, then up to three contact pages) for the ways they ask to
 * be contacted: email, phone, contact form, Facebook, Instagram, WhatsApp, plus a picture of them.
 * Only what the company publishes itself. It says who it is, follows robots.txt, and checks every hop
 * against private addresses; pages are size- and time-capped.
 */
import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPrivateAddress } from "@/lib/integrations/webhooks";
import { phoneKey, safeUrl, siteHost, type ContactLinks } from "./contact";
import { extractEmails, pickEmail } from "./emails";

/** Why a website gave nothing: it asks bots to stay out, turned us away, or is down. */
export type Unread = "robots" | "refused" | "down";
export type SiteInfo = Required<ContactLinks> & { ok: boolean; why: Unread | null; email: string | null; phone: string | null };
const EMPTY: SiteInfo = { ok: false, why: null, email: null, phone: null, form: null, facebook: null, instagram: null, whatsapp: null, photo: null, open24: false };

const BOT = "enqorbot";
const USER_AGENT = "EnqorBot/1.0 (+https://www.enqor.site)";
const MAX_PAGE = 1_500_000;
const MAX_IMAGE = 4_000_000;

async function assertPublic(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("bad protocol");
  if (url.username || url.password) throw new Error("credentials in url");
  if (url.port && url.port !== "80" && url.port !== "443") throw new Error("bad port");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.(localhost|local|internal))$/i.test(host)) throw new Error("local host");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error("private address");
}

/** GET with every redirect checked. Null when it isn't there, isn't the wanted type, or is too slow. */
async function get(start: string, deadline: number, accept: string, maxBytes: number, allowed?: (u: URL) => Promise<boolean>): Promise<{ status: number; type: string; body: Buffer; url: string } | null> {
  let url = new URL(start);
  for (let hop = 0; hop < 5; hop++) {
    const left = deadline - Date.now();
    if (left < 300) return null;
    await assertPublic(url);
    if (allowed && !(await allowed(url))) throw new Error("robots");
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(Math.min(left, 6000)),
      headers: { "User-Agent": USER_AGENT, Accept: accept, "Accept-Language": "en-US,en;q=0.9" },
      cache: "no-store",
    });
    const to = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && to) {
      await res.body?.cancel().catch(() => {});
      url = new URL(to, url);
      continue;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = res.ok ? res.body?.getReader() : undefined;
    while (reader && size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await (reader ? reader.cancel() : res.body?.cancel())?.catch(() => {});
    return { status: res.status, type: (res.headers.get("content-type") ?? "").toLowerCase(), body: Buffer.concat(chunks), url: url.toString() };
  }
  return null;
}

/** robots.txt rules for us: our own group if there is one, otherwise "*". Longest matching rule wins. */
export function robotsAllows(txt: string, pathname: string): boolean {
  const groups: Array<{ agents: string[]; rules: Array<[boolean, string]> }> = [];
  let open = false;
  for (const raw of txt.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "user-agent") {
      if (!open) groups.push({ agents: [], rules: [] });
      groups[groups.length - 1].agents.push(m[2].toLowerCase());
      open = true;
    } else if ((key === "allow" || key === "disallow") && groups.length) {
      open = false;
      if (m[2]) groups[groups.length - 1].rules.push([key === "allow", m[2]]);
    } else open = false;
  }
  const own = groups.filter((g) => g.agents.includes(BOT));
  const rules = (own.length ? own : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  let best: [number, boolean] = [-1, true];
  for (const [allow, pattern] of rules) {
    const re = new RegExp(`^${pattern.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*").replace(/\$(?!$)/g, "\\$")}`);
    if (re.test(pathname) && (pattern.length > best[0] || (pattern.length === best[0] && allow))) best = [pattern.length, allow];
  }
  return best[1];
}

function robotsCheck(deadline: number) {
  const seen = new Map<string, Promise<string | null>>();
  return async (u: URL) => {
    let txt = seen.get(u.origin);
    if (!txt) {
      // No robots.txt means no rules. A site that can't answer for it is left alone.
      txt = get(new URL("/robots.txt", u).toString(), deadline, "text/plain,*/*;q=0.5", 200_000)
        .then((r) => (!r || r.status >= 500 ? null : r.status === 200 ? r.body.toString("utf8") : ""))
        .catch(() => null);
      seen.set(u.origin, txt);
    }
    const rules = await txt;
    if (rules === null) throw new Error("no answer");
    return robotsAllows(rules, u.pathname + u.search);
  };
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#0?38;/g, "&").trim();
const attr = (tag: string, name: string) => { const m = tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")); return m ? decode(m[1] ?? m[2] ?? m[3] ?? "") : null; };
const hrefs = (html: string) => [...html.matchAll(/<a\b[^>]*>/gi)].map((m) => attr(m[0], "href")).filter((h): h is string => !!h);

/** Contact-ish links, same site only, the most contact-like first. */
export function contactLinks(html: string, base: string): string[] {
  const out = new Map<string, number>();
  for (const h of hrefs(html)) {
    const rank = /contact/i.test(h) ? 0 : /get-in-touch|request|schedule|book|quote|estimate/i.test(h) ? 1 : /about|location/i.test(h) ? 2 : -1;
    if (rank < 0 || /^(mailto|tel|javascript):/i.test(h)) continue;
    try {
      const u = new URL(h, base);
      u.hash = "";
      if (siteHost(u.toString()) === siteHost(base) && !/\.(pdf|jpe?g|png|webp|docx?)$/i.test(u.pathname) && u.toString() !== base && !out.has(u.toString())) out.set(u.toString(), rank);
    } catch { /* not a link */ }
  }
  return [...out].sort((a, b) => a[1] - b[1]).slice(0, 3).map(([u]) => u);
}

/** A form that asks for a message or an email address: not a search box or a sign-in. */
export function hasContactForm(html: string): boolean {
  for (const m of html.matchAll(/<form\b[\s\S]*?<\/form>/gi)) {
    const f = m[0];
    if (/type\s*=\s*["']?password/i.test(f)) continue;
    if (/<textarea/i.test(f) || (/type\s*=\s*["']?email|name\s*=\s*["'][^"']*email/i.test(f) && /type\s*=\s*["']?tel|phone/i.test(f))) return true;
  }
  return /<iframe\b[^>]+src\s*=\s*["'][^"']*(jotform|typeform|wufoo|formstack|housecallpro|getjobber|leadconnectorhq|hsforms)[^"']*["']/i.test(html);
}

const FB_JUNK = /^\/(sharer|share|dialog|plugins|tr|login|help|policies|events|groups|photo|watch|hashtag|v\d)/i;
export function socialLinks(html: string): Pick<SiteInfo, "facebook" | "instagram" | "whatsapp"> {
  const out = { facebook: null as string | null, instagram: null as string | null, whatsapp: null as string | null };
  for (const h of hrefs(html)) {
    const s = safeUrl(h.startsWith("//") ? `https:${h}` : h);
    if (!s) continue;
    const u = new URL(s);
    const host = u.hostname.replace(/^(www|m|web|business)\./, "");
    if (!out.facebook && (host === "facebook.com" || host === "fb.com") && u.pathname.length > 2 && !FB_JUNK.test(u.pathname)) out.facebook = `https://www.facebook.com${u.pathname}${u.pathname === "/profile.php" ? `?id=${u.searchParams.get("id") ?? ""}` : ""}`;
    if (!out.instagram && host === "instagram.com" && /^\/[\w.]+\/?$/.test(u.pathname) && !/^\/(p|reel|explore|accounts)\/?$/.test(u.pathname)) out.instagram = `https://www.instagram.com${u.pathname}`;
    // Only a chat link they put on their site themselves. A phone number alone doesn't mean WhatsApp.
    const wa = host === "wa.me" ? u.pathname.slice(1) : /(^|\.)whatsapp\.com$/.test(u.hostname) && /^\/send\/?$/.test(u.pathname) ? u.searchParams.get("phone") ?? "" : "";
    const digits = wa.replace(/\D/g, "");
    if (!out.whatsapp && digits.length >= 10 && digits.length <= 15) out.whatsapp = `https://wa.me/${digits.length === 10 ? `1${digits}` : digits}`;
  }
  return out;
}

/** The picture they chose for link previews, or their logo. */
export function sitePhoto(html: string, base: string): string | null {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (k: string) => { const t = metas.find((x) => (attr(x, "property") ?? attr(x, "name"))?.toLowerCase() === k); return t ? attr(t, "content") : null; };
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const logo = imgs.find((t) => /logo/i.test(t));
  const schema = html.match(/"(?:logo|image)"\s*:\s*(?:\{[^{}]*?"url"\s*:\s*)?"(https?:[^"]+)"/i)?.[1]?.replace(/\\\//g, "/");
  for (const c of [meta("og:image:secure_url"), meta("og:image"), meta("twitter:image"), schema, logo && (attr(logo, "data-src") ?? attr(logo, "src"))]) {
    if (!c || c.startsWith("data:")) continue;
    try {
      const u = safeUrl(new URL(c, base).toString(), 1000);
      if (u && !/\.svg(\?|$)/i.test(u)) return u;
    } catch { /* next */ }
  }
  return null;
}

export function sitePhone(html: string): string | null {
  for (const h of hrefs(html)) if (/^tel:/i.test(h)) { const d = phoneKey(h.replace(/%20/g, " ")); if (d) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`; }
  return null;
}
const visible = (html: string) => html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
export const saysOpen24 = (html: string) => /\b24\s*\/\s*7\b|\bopen 24 hours\b|\b24[\s-]*hours? (a day|service|emergency|hvac|ac|air|heating|repair)\b|around the clock/i.test(visible(html));

/** Everything useful on one page. */
export function readPage(html: string, url: string) {
  return { emails: extractEmails(html), phone: sitePhone(html), form: hasContactForm(html) ? url : null, ...socialLinks(html), photo: sitePhoto(html, url), open24: saysOpen24(html) };
}

const recent = new Map<string, { at: number; info: SiteInfo }>();
const KEEP = 6 * 3600_000;
/** Never throws. About 12 seconds at most; answers are kept for a few hours so adding a company is instant. */
export async function readWebsite(website: string | null | undefined): Promise<SiteInfo> {
  const start = safeUrl(website && !/^https?:\/\//i.test(website) ? `https://${website}` : website);
  if (!start) return EMPTY;
  const hit = recent.get(start);
  if (hit && Date.now() - hit.at < KEEP) return hit.info;
  const deadline = Date.now() + 12_000;
  const allowed = robotsCheck(deadline);
  let why: Unread = "down";
  const page = async (u: string) => {
    const r = await get(u, deadline, "text/html,application/xhtml+xml", MAX_PAGE, allowed).catch((e) => { why = e instanceof Error && e.message === "robots" ? "robots" : "down"; return null; });
    if (r) why = [401, 403, 406, 429].includes(r.status) ? "refused" : "down";
    return r && r.status === 200 && (!r.type || r.type.includes("html")) ? { html: r.body.toString("utf8"), url: r.url } : null;
  };
  let home = await page(start);
  // Old listings often have a form of the address that no longer answers: try the other of http/https, with www.
  if (!home && why === "down" && !new URL(start).port) {
    const other = new URL(start);
    other.protocol = other.protocol === "http:" ? "https:" : "http:";
    if (other.hostname.split(".").length === 2) other.hostname = `www.${other.hostname}`;
    home = await page(other.toString());
  }
  const info: SiteInfo = { ...EMPTY, why: home ? null : why };
  if (home) {
    info.ok = true;
    const emails: string[] = [];
    const take = (p: { html: string; url: string }, main: boolean) => {
      const x = readPage(p.html, p.url);
      emails.push(...x.emails);
      info.phone ??= x.phone; info.facebook ??= x.facebook; info.instagram ??= x.instagram; info.whatsapp ??= x.whatsapp; info.photo ??= x.photo;
      if (x.form && (!info.form || /contact/i.test(p.url))) info.form = x.form;
      if (main) info.open24 = x.open24;
    };
    take(home, true);
    const links = contactLinks(home.html, home.url);
    for (const link of links.length ? links : [new URL("/contact", home.url).toString()]) {
      if (info.form && info.form !== home.url && pickEmail(emails, home.url)) break;
      const p = await page(link);
      if (p) take(p, false);
    }
    info.email = pickEmail(emails, home.url);
  }
  if (recent.size > 500) recent.delete(recent.keys().next().value!);
  recent.set(start, { at: Date.now(), info });
  return info;
}
export async function findEmailOnWebsite(website: string | null): Promise<string | null> {
  return (await readWebsite(website)).email;
}

const IMAGE = /^image\/(jpeg|png|webp|gif|avif)\b/;
/** A company's own picture, passed through our site so the page's security rules can stay strict. */
export async function fetchPhoto(url: string): Promise<{ type: string; body: Buffer } | null> {
  const u = safeUrl(url, 1000);
  if (!u) return null;
  const deadline = Date.now() + 8000;
  const r = await get(u, deadline, "image/avif,image/webp,image/png,image/jpeg,image/gif", MAX_IMAGE + 1, robotsCheck(deadline)).catch(() => null);
  const type = r?.type.match(IMAGE)?.[0];
  return r && r.status === 200 && type && r.body.length <= MAX_IMAGE ? { type, body: r.body } : null;
}
