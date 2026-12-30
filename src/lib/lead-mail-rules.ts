/**
 * Reading the "you have a new lead" emails that other sites send. Pure rules, no database.
 * The sites don't publish their layouts and change them, so nothing here depends on one: it looks for
 * labels ("Phone: …", or the label on one line and the answer on the next) and for a contact block.
 * What it can't read is set aside for a person, never guessed.
 */
import type { LeadSource } from "@/lib/types";
import { cleanName, isTextableNumber, normalizeEmail, normalizePhone, parseEmailAddress } from "@/lib/workflows/rules";

export const SITES = {
  google_lsa: { name: "Google Local Services", domains: ["google.com"] },
  angi: { name: "Angi", domains: ["angi.com", "angieslist.com", "homeadvisor.com"] },
  thumbtack: { name: "Thumbtack", domains: ["thumbtack.com"] },
  yelp: { name: "Yelp", domains: ["yelp.com"] },
  facebook: { name: "Facebook", domains: ["facebookmail.com", "facebook.com", "meta.com"] },
} as const satisfies Partial<Record<LeadSource, { name: string; domains: readonly string[] }>>;
export type Site = keyof typeof SITES;

/** Gmail search that finds these emails, for the forwarding filter. */
export const GMAIL_FILTER = '{from:angi.com from:homeadvisor.com from:thumbtack.com from:yelp.com from:facebookmail.com (from:google.com "local services")}';

const onDomain = (host: string, domains: readonly string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));

export function siteOf(sender: string, subjectAndText: string): Site | null {
  const { email } = parseEmailAddress(sender);
  const host = email?.split("@")[1] ?? "";
  for (const [site, s] of Object.entries(SITES) as Array<[Site, (typeof SITES)[Site]]>) {
    if (!onDomain(host, s.domains)) continue;
    // Google sends all sorts of email; only Local Services is about leads.
    if (site === "google_lsa" && !/local[\s-]?services/i.test(`${sender} ${subjectAndText}`)) continue;
    return site;
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", middot: "·", bull: "•", copy: "©" };
const char = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
const decode = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (m, d, h, n) => (d ? char(Number(d)) : h ? char(parseInt(h, 16)) : ENTITIES[String(n).toLowerCase()] ?? m));

const BLOCK = new Set(["br", "p", "div", "tr", "td", "th", "li", "ul", "ol", "table", "h1", "h2", "h3", "h4", "h5", "h6", "section", "blockquote"]);
const HIDDEN = new Set(["style", "script", "head", "title"]);
const tidy = (s: string) =>
  decode(s)
    .split("\n")
    .map((l) => l.slice(0, MAX_LINE).replace(/[\s\u200b-\u200f\u034f\ufeff]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
/** No label, number or address is longer, and it keeps every rule below quick on hostile input. */
const MAX_LINE = 1500;

/**
 * One pass through an HTML email: its words, one line per block so labels and answers stay apart, and its links.
 * Written as a scan, not as patterns: anyone can send an email, and patterns like <a[^>]*> crawl on broken HTML.
 */
function scanHtml(raw: string): { text: string; links: Array<{ href: string; label: string }> } {
  const html = raw.slice(0, 400_000);
  const lower = html.toLowerCase();
  const out: string[] = [];
  const links: Array<{ href: string; label: string }> = [];
  let open: { href: string; at: number } | null = null;
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    out.push(html.slice(i, lt < 0 ? undefined : lt).replace(/\s+/g, " "));
    if (lt < 0) break;
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    const gt = html.indexOf(">", lt);
    if (gt < 0) break;
    const tag = html.slice(lt + 1, Math.min(gt, lt + 4000));
    const closing = tag.startsWith("/");
    const name = tag.slice(closing ? 1 : 0, 20).match(/^[a-z][a-z0-9]*/i)?.[0].toLowerCase() ?? "";
    i = gt + 1;
    if (!name) continue;
    if (!closing && HIDDEN.has(name)) {
      const end = lower.indexOf(`</${name}`, i);
      if (end < 0) break;
      i = end;
      continue;
    }
    if (name === "a") {
      if (open && links.length < 300) links.push({ href: open.href, label: tidy(out.slice(open.at).join("").slice(0, 600)) });
      const href = closing ? null : tag.match(/\shref\s{0,5}=\s{0,5}["']([^"']+)["']/i)?.[1];
      open = href ? { href, at: out.length } : null;
    }
    if (BLOCK.has(name)) out.push("\n");
  }
  return { text: tidy(out.join("")), links };
}

export const htmlToText = (html: string) => scanHtml(html).text;

/** The site's own page for answering this customer: a secure link on the site's domain, from a button that says so. */
export function replyLink(site: Site | null, html: string | null | undefined, text: string): string | null {
  if (!site) return null;
  const ok = (raw: string) => {
    try {
      const u = new URL(decode(raw.trim()));
      return u.protocol === "https:" && !u.username && u.href.length <= 2000 && onDomain(u.hostname, SITES[site].domains) ? u.href : null;
    } catch {
      return null;
    }
  };
  const says = /\b(view|see|reply|respond|open|contact|message|quote|lead)\b/i;
  const never = /unsubscribe|privacy|terms|settings|preferences|help|app store|google play/i;
  for (const { href, label } of html ? scanHtml(html).links : []) {
    if (says.test(label) && !never.test(label)) {
      const u = ok(href);
      if (u) return u;
    }
  }
  for (const line of text.split("\n")) {
    const m = line.match(/https:\/\/[^\s<>"')\]]+/);
    if (m && says.test(line.replace(m[0], " ")) && !never.test(line)) {
      const u = ok(m[0]);
      if (u) return u;
    }
  }
  return null;
}

const LABELS: Array<[key: "name" | "first" | "last" | "phone" | "email" | "address" | "city" | "zip" | "service" | "message", label: RegExp]> = [
  ["first", /^first name$/],
  ["last", /^last name$/],
  ["name", /^(?:(?:customer|homeowner|consumer|client|contact|lead|full|your)(?:'s)? )?name$|^(?:customer|homeowner|consumer|client)$/],
  ["phone", /^(?:(?:customer|homeowner|consumer|client|contact|primary|home|mobile|cell|best|daytime|evening)(?:'s)? )?(?:phone|telephone|mobile|cell)(?: ?(?:number|no\.?|#))?$|^(?:contact|mobile|cell) number$/],
  ["email", /^(?:(?:customer|homeowner|consumer|client|contact|primary)(?:'s)? )?e-?mail(?: address)?$/],
  ["address", /^(?:(?:customer|home|street|service|job|project|property)(?:'s)? )?address$/],
  ["city", /^(?:city|location|job location|service location|project location|service area)$/],
  ["zip", /^(?:zip|zip ?code|postal code|job zip(?: ?code)?)$/],
  ["service", /^(?:service|services|service (?:type|requested|needed)|job type|job category|category|project|project type|task|task name|lead type)$/],
  ["message", /^(?:message|comments?|customer comments?|description|(?:job|project|service|request|lead) (?:description|details|summary)|details|additional (?:details|info|information|comments)|notes?|what (?:do|can) (?:you|we) .{0,40}|how can we help(?: you)?)$/],
];
const HEADING = /^(?:customer|contact|homeowner|consumer|client|lead) (?:information|info|details|contact)$/i;
const FOOTER = /unsubscribe|privacy (?:policy|notice|statement)|terms (?:of|and|&)|all rights reserved|©|you(?:'|’)?re receiving this|you (?:are receiving|received) this|manage (?:your )?(?:email|notification)|email preferences|help cent(?:er|re)|do not reply to this/i;
const FILLER = /^(?:hi|hello|hey)\b.{0,40}[,!]$|^(?:view|see|reply|respond|open|call|text|contact|message)\b.{0,30}$|^https?:\/\/\S+$/i;
const TOLL_FREE = /^\+18(?:00|33|44|55|66|77|88)/;

const labelOf = (s: string) => {
  const k = s.replace(/[’]/g, "'").replace(/[:*?\s]+$/, "").replace(/^[*•\-\s]+/, "").trim().toLowerCase();
  return k.length <= 45 ? LABELS.find(([, re]) => re.test(k))?.[0] ?? null : null;
};

type Found = Partial<Record<(typeof LABELS)[number][0], string>>;

function labelled(lines: string[]): Found {
  const out: Found = {};
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    // "Phone: (614) 555-0172", "*Phone* (bold in plain text): …", "Phone | …"
    const m = line.match(/^([^:|]{2,45}?)\s*[:|]\s*(\S.*)$/);
    const inline = m ? labelOf(m[1]!) : null;
    if (m && inline) {
      const parts = [m[2]!];
      // A message can run over several lines, until the next label or the footer.
      if (inline === "message") while (i + 1 < lines.length && !startsNew(lines[i + 1]!)) parts.push(lines[++i]!);
      out[inline] ??= parts.join("\n");
      continue;
    }
    const alone = labelOf(line);
    if (!alone || i + 1 >= lines.length || startsNew(lines[i + 1]!)) continue;
    const parts = [lines[++i]!];
    if (alone === "message") while (i + 1 < lines.length && !startsNew(lines[i + 1]!)) parts.push(lines[++i]!);
    out[alone] ??= parts.join("\n");
  }
  return out;
}

function startsNew(line: string): boolean {
  const m = line.match(/^([^:|]{2,45}?)\s*[:|]/);
  return Boolean(labelOf(line) || (m && labelOf(m[1]!)) || HEADING.test(line) || FOOTER.test(line) || /^(?:view|reply|respond|open|see) .{0,30}$/i.test(line));
}

const looksLikeName = (s: string | null | undefined) => Boolean(s && /^\p{Lu}[\p{L}'’.-]*(?: (?:\p{Lu}[\p{L}'’.-]*|de|la|van|von)){0,3}$/u.test(s) && !NOT_A_NAME.test(s));
const NOT_A_NAME = /\b(?:angi|angie|homeadvisor|thumbtack|yelp|google|facebook|meta|instagram|leads?|customers?|homeowners?|new|you|your|messages?|quotes?|requests?|jobs?|local|services?|information|details|team|today|now)\b/i;

const LEAD_SUBJECT = /\bnew (?:\w+[ -]){0,3}(?:lead|message|request|customer|job|opportunity|inquiry|enquiry|quote|booking|appointment)\b|\b(?:wants?|requested|requesting|is looking for|asked for|needs?|is interested)\b|\b(?:lead|quote request|request (?:a|for) quote|sent you a message|message from|booking request)\b/i;
const NOT_A_LEAD = /\b(?:invoice|receipt|statement|billing|payment|budget|refund|credit(?:s|ed)?|password|verify|verification|sign[- ]?in|security|weekly|monthly|summary|report|newsletter|webinar|tips?|insights?|policy|terms|new review|left (?:you )?a review|reviewed|how to|get more|boost|upgrade|save \d|% off)\b/i;
const FOLLOW_UP = /\b(?:message|messaged|replied|reply|responded|response)\b/i;

export type ReadMail = {
  site: Site | null;
  kind: "lead" | "aside" | "confirm";
  /** About a customer who's probably already here ("Dana replied"). */
  followUp: boolean;
  name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  message: string | null;
  link: string | null;
  code: string | null;
  sender: string;
  subject: string;
  text: string;
};

export type MailIn = { from: string; subject?: string | null; text?: string | null; html?: string | null };

/** Someone pressed Forward: the site's own email is inside, under its "From:" line. */
function unwrap(from: string, subject: string, lines: string[]) {
  const at = lines.findIndex((l) => /^[-\s]*(?:forwarded message|original message)[-\s]*$|^begin forwarded message:?$/i.test(l));
  const start = at >= 0 ? at + 1 : /^(?:fwd?|fw):/i.test(subject) ? lines.findIndex((l) => /^\*?from:?\*?\s/i.test(l)) : -1;
  if (start < 0) return { from, subject, lines };
  let i = start;
  const head: Record<string, string> = {};
  for (; i < lines.length && i < start + 8; i++) {
    const m = lines[i]!.match(/^\*?(from|date|sent|subject|to|cc|reply-to)\*?:\*?\s*(.*)$/i);
    if (!m) break;
    head[m[1]!.toLowerCase()] = m[2]!;
  }
  if (!head.from) return { from, subject, lines };
  // Outlook writes "Angi [mailto:leads@angi.com]".
  const inner = head.from.replace(/\[mailto:([^\]]+)\]/i, "<$1>");
  return { from: inner, subject: head.subject ?? subject.replace(/^(?:fwd?|fw):\s*/i, ""), lines: lines.slice(i) };
}

export function readLeadMail(mail: MailIn, isOurs: (phone: string) => boolean = () => false): ReadMail {
  const plain = (mail.text ?? "").replace(/\r\n?/g, "\n").slice(0, 100_000);
  const a = readText(mail, plain, isOurs);
  if (!mail.html) return a;
  // The plain-text half is often a stub ("View this email in your browser"), so the HTML gets its say.
  const b = readText(mail, htmlToText(mail.html), isOurs);
  const score = (r: ReadMail) => (r.kind === "confirm" ? 100 : (r.phone ? 4 : 0) + (r.email ? 2 : 0) + (r.name ? 2 : 0) + (r.address ? 1 : 0) + (r.message ? 1 : 0));
  return score(b) > score(a) || !plain.trim() ? b : a;
}

function readText(mail: MailIn, body: string, isOurs: (phone: string) => boolean): ReadMail {
  mail = { ...mail, from: mail.from.slice(0, 500) };
  const all = body.split("\n").slice(0, 3000).map((l) => l.slice(0, MAX_LINE).replace(/^\s*>+\s?/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const { from, subject, lines: inner } = unwrap(mail.from, (mail.subject ?? "").slice(0, 500).replace(/\s+/g, " ").trim(), all);
  const text = inner.join("\n");
  const site = siteOf(from, `${subject}\n${text}`);
  const base = { site, followUp: false, name: null, phone: null, email: null, address: null, message: null, link: null, code: null, sender: from.slice(0, 300), subject: subject.slice(0, 300), text: text.slice(0, 20_000) };

  const address = parseEmailAddress(from).email ?? "";
  if (/^forwarding-noreply@google\.com$/.test(address)) {
    const code = `${text}\n${subject}`.match(/confirmation code:?\s*(\d{6,12})/i)?.[1] ?? subject.match(/#\s?(\d{6,12})/)?.[1] ?? null;
    return { ...base, kind: code ? "confirm" : "aside", code };
  }

  const end = inner.findIndex((l) => FOOTER.test(l));
  const lines = end > 0 ? inner.slice(0, end) : inner;
  const f = labelled(lines);

  const goodPhone = (raw: string | null | undefined) => {
    const p = normalizePhone(raw?.match(/\+?[\d(][\d\s().-]{8,18}\d(?:\s*(?:x|ext\.?)\s*\d+)?/i)?.[0]);
    return p && isTextableNumber(p) && !TOLL_FREE.test(p) && !isOurs(p) ? p : null;
  };
  // The site's own addresses pass messages on or go nowhere; neither is the customer's email.
  const goodEmail = (raw: string | null | undefined) => {
    const e = normalizeEmail(raw?.match(/[^\s<>()[\],;:"']+@[^\s<>()[\],;:"']+\.[a-z]{2,}/i)?.[0]);
    if (!e || /^(?:no-?reply|do-?not-?reply|support|help)@/.test(e)) return null;
    return Object.values(SITES).some((s) => onDomain(e.split("@")[1]!, s.domains)) ? null : e;
  };

  // No label: a phone number or email that has a line to itself, if there's only one such customer in the email.
  const onlyOne = <T>(xs: Array<{ v: T; i: number }>) => (new Set(xs.map((x) => x.v)).size === 1 ? xs[0]! : null);
  const lonePhone = onlyOne(lines.flatMap((l, i) => (/^\+?[\d(][\d\s().-]{8,18}\d$/.test(l) && goodPhone(l) ? [{ v: goodPhone(l)!, i }] : [])));
  const loneEmail = onlyOne(lines.flatMap((l, i) => (/^\S+@\S+$/.test(l) && goodEmail(l) ? [{ v: goodEmail(l)!, i }] : [])));
  const phone = goodPhone(f.phone) ?? lonePhone?.v ?? null;
  const email = goodEmail(f.email) ?? loneEmail?.v ?? null;

  // The contact block: a heading ("Customer information") or the lines around the number.
  const headed = lines.findIndex((l) => HEADING.test(l.replace(/:$/, "")));
  const blockAt = headed >= 0 ? headed + 1 : lonePhone ? lonePhone.i - 1 : loneEmail ? loneEmail.i - 1 : -1;
  const NAME = "(\\p{Lu}[\\p{L}'’-]*(?: \\p{Lu}[\\p{L}'’-]*\\.?)?)";
  const inSubject =
    subject.match(new RegExp(`\\b(?:from|for|by|with)[: ]+${NAME}(?=$|[\\s.,!:(-])`, "u"))?.[1] ??
    subject.match(new RegExp(`^(?:[^:]{0,30}: )?${NAME}\\.? (?:wants|requested|is |asked|needs|sent|messaged|replied|responded)`, "u"))?.[1];
  const both = [f.first, f.last].filter(Boolean).join(" ");
  const name = cleanName([f.name, both, lines[blockAt], inSubject].find((n) => looksLikeName(n)) ?? (f.name && !/\d|@/.test(f.name) ? f.name : null));

  const STREET = /^\d{1,6} [^,]{3,60},? .*\b[A-Z]{2}\b(?: \d{5}(?:-\d{4})?)?$/;
  const near = blockAt >= 0 ? lines.slice(blockAt, blockAt + 6).find((l) => STREET.test(l)) : null;
  const area = [f.city, f.zip && !f.city?.includes(f.zip) ? f.zip : null].filter(Boolean).join(" ");
  const where = f.address ? [f.address, area && !f.address.includes(f.zip ?? "\u0000") && !/\d{5}$/.test(f.address) ? area : null].filter(Boolean).join(", ") : near ?? (area || null);

  let message = [f.service ? `Service: ${f.service}` : null, f.message].filter(Boolean).join("\n") || null;
  if (!f.message) {
    // Nothing marked as the message: give the team what the email says, without greetings, buttons and what's shown elsewhere.
    const rest = lines.filter((l, i) => !FILLER.test(l) && !HEADING.test(l.replace(/:$/, "")) && !startsNew(l) && !(i > 0 && labelOf(lines[i - 1]!)) && l !== name && l !== near && !goodPhone(l) && !goodEmail(l) && !/^emergency.{0,20}\bno$/i.test(l));
    message = [f.service ? `Service: ${f.service}` : null, rest.join("\n").slice(0, 1500)].filter(Boolean).join("\n") || subject || null;
  }

  const contact = Boolean(phone || email);
  const about = LEAD_SUBJECT.test(subject);
  const kind = NOT_A_LEAD.test(subject) && !(about && (f.phone || f.email)) ? "aside"
    : site ? (contact || (about && (name || f.message || f.service)) ? "lead" : "aside")
    // Another sender (a smaller lead site, a website's own form): only with a labelled contact.
    : goodPhone(f.phone) || (goodEmail(f.email) && (f.message || f.name)) ? "lead" : "aside";
  return { ...base, kind, followUp: FOLLOW_UP.test(subject), name, phone, email, address: where?.slice(0, 300) ?? null, message: message?.slice(0, 4000) ?? null, link: replyLink(site, mail.html, text) };
}
