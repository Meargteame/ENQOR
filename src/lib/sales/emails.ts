/** Picks a company's public contact email out of its web pages. Reading the pages is in website.ts. */
import "server-only";
import { siteHost } from "./contact";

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

const FREEMAIL = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|aol|icloud|me|mac|comcast|att|sbcglobal|bellsouth|verizon|cox|charter|earthlink|protonmail|proton)\.(com|net|me)$/i;
const label = (host: string) => host.split(".").slice(-2)[0].replace(/[^a-z0-9]/g, "");
/** Their own domain, a mailbox small shops use (gmail…), or a sister domain. Not their web designer's address. */
function belongsTo(email: string, host: string): boolean {
  const domain = email.split("@")[1];
  if (!host || domain === host || domain.endsWith(`.${host}`) || host.endsWith(`.${domain}`) || FREEMAIL.test(domain)) return true;
  const a = label(domain), b = label(host);
  return a.length >= 5 && b.length >= 5 && (a.includes(b) || b.includes(a));
}

/** Best address for a cold email: same domain as the website first, then a role address (info@, office@…). */
export function pickEmail(found: string[], website: string | null): string | null {
  const host = siteHost(website) ?? "";
  const emails = found.filter((e) => belongsTo(e, host));
  if (!emails.length) return null;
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
