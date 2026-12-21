/**
 * Finds a public contact email on a company's own website (home page, then contact pages), so
 * adding a company from Find doesn't mean copying its email by hand. Public sites only: every
 * hop is checked against private addresses, pages are size- and time-capped.
 */
import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPrivateAddress } from "@/lib/integrations/webhooks";

const JUNK_DOMAINS = /(^|\.)(example\.(com|org)|domain\.com|email\.com|yourdomain\.com|yoursite\.com|sentry\.io|sentry-next\.wixpress\.com|wixpress\.com|wix\.com|godaddy\.com|squarespace\.com|schema\.org|w3\.org|googleapis\.com|cloudflare\.com)$/i;
const JUNK_LOCAL = /^(no-?reply|donotreply|privacy|abuse|webmaster|postmaster|example|user|name|email|your\.?email|test)$/i;
const FILE_EXT = /\.(png|jpe?g|gif|svg|webp|avif|css|js|ico)$/i;
const PREFERRED = ["info", "office", "service", "contact", "hello", "sales", "support", "admin", "booking", "schedule"];

/** Every plausible address in an HTML page (plain text, mailto: links, and &#64; / [at] forms). */
export function extractEmails(html: string): string[] {
  const text = html
    .replace(/&#64;|&#x40;|\s*\[at\]\s*|\s*\(at\)\s*/gi, "@")
    .replace(/&#46;|\s*\[dot\]\s*/gi, ".")
    .replace(/%40/g, "@");
  const found = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,24}/gi) ?? [];
  const out = new Set<string>();
  for (const raw of found) {
    const e = raw.toLowerCase().replace(/^[._%+-]+/, "").replace(/\.+$/, "");
    const [local, domain] = e.split("@");
    if (!local || !domain || FILE_EXT.test(e) || JUNK_DOMAINS.test(domain) || JUNK_LOCAL.test(local) || /^[0-9a-f]{16,}$/.test(local)) continue;
    out.add(e);
  }
  return [...out];
}

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");

/** Best address for a cold email: same domain as the website first, then a role address (info@, office@…). */
export function pickEmail(emails: string[], website: string | null): string | null {
  if (!emails.length) return null;
  let host = "";
  try { host = website ? bareHost(new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname) : ""; } catch { /* keep "" */ }
  const score = (e: string) => {
    const [local, domain] = e.split("@");
    let s = 0;
    if (host && (domain === host || domain.endsWith(`.${host}`) || host.endsWith(`.${domain}`))) s += 10;
    const i = PREFERRED.indexOf(local);
    if (i >= 0) s += 5 - i * 0.1;
    if (/gmail|yahoo|outlook|hotmail|aol|icloud/.test(domain)) s += 2; // small shops often use these
    return s;
  };
  return [...emails].sort((a, b) => score(b) - score(a))[0];
}

async function assertPublic(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("bad protocol");
  if (url.username || url.password) throw new Error("credentials in url");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.(localhost|local|internal))$/i.test(host)) throw new Error("local host");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error("private address");
}

const MAX_BYTES = 1_500_000;
async function getPage(start: string, deadline: number): Promise<{ html: string; url: string } | null> {
  let url = new URL(start);
  for (let hop = 0; hop < 4; hop++) {
    const left = deadline - Date.now();
    if (left < 500) return null;
    await assertPublic(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(Math.min(left, 6000)),
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", Accept: "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" },
      cache: "no-store",
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    if (!res.ok || !(res.headers.get("content-type") ?? "text/html").includes("html")) return null;
    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    reader.cancel().catch(() => {});
    return { html: new TextDecoder().decode(Buffer.concat(chunks)), url: url.toString() };
  }
  return null;
}

/** Contact-ish links on the home page, same site only. */
function contactLinks(html: string, base: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
    if (!/contact|about|get-in-touch|reach|location/i.test(m[1])) continue;
    try {
      const u = new URL(m[1], base);
      if (bareHost(u.hostname) === bareHost(new URL(base).hostname) && !out.includes(u.toString())) out.push(u.toString());
    } catch { /* skip */ }
  }
  return out.slice(0, 3);
}

/** Never throws; returns null when nothing usable is found within ~12 seconds. */
export async function findEmailOnWebsite(website: string | null): Promise<string | null> {
  if (!website) return null;
  const start = /^https?:\/\//i.test(website) ? website : `https://${website}`;
  const deadline = Date.now() + 12_000;
  try {
    const home = await getPage(start, deadline).catch(() => null);
    if (!home) return null;
    let all = extractEmails(home.html);
    const best = pickEmail(all, website);
    if (best && best.split("@")[1] && bareHost(new URL(home.url).hostname).endsWith(best.split("@")[1])) return best;
    const extra = contactLinks(home.html, home.url);
    const fallbacks = extra.length ? extra : [new URL("/contact", home.url).toString(), new URL("/contact-us", home.url).toString()];
    for (const link of fallbacks) {
      const page = await getPage(link, deadline).catch(() => null);
      if (page) all = [...all, ...extractEmails(page.html)];
      if (pickEmail(all, website)) break;
    }
    return pickEmail(all, website);
  } catch {
    return null;
  }
}
