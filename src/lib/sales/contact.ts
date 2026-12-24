/**
 * Ways to reach a company beyond email and phone (contact form, Facebook, WhatsApp…), pure logic.
 * They're kept as plain "Label: link" lines in the company's notes, so they need no database change,
 * can be read and edited by hand, and go out with the CSV export.
 */
import type { Company, CompanyInput } from "./model";

export const FOUND_SOURCE = "Find companies";
/** Companies from a list the operator added say which one, so emails don't talk about furnaces to a dentist. */
export const listSource = (label?: string | null) => (label ? `${FOUND_SOURCE}: ${label}`.slice(0, 60) : FOUND_SOURCE);
export const otherTrade = (source?: string | null) => (source?.startsWith(`${FOUND_SOURCE}: `) ? source.slice(FOUND_SOURCE.length + 2) : null);
export type ContactLinks = { form?: string | null; facebook?: string | null; instagram?: string | null; whatsapp?: string | null; photo?: string | null; open24?: boolean };

const LABELS: Array<[Exclude<keyof ContactLinks, "open24">, string]> = [
  ["form", "Contact form"],
  ["whatsapp", "WhatsApp"],
  ["facebook", "Facebook"],
  ["instagram", "Instagram"],
  ["photo", "Photo"],
];
const OPEN_24 = "Says it answers 24/7";

/** http(s) links only; anything else (javascript:, data:, junk) is dropped. */
export function safeUrl(v: unknown, max = 500): string | null {
  if (typeof v !== "string" || !v.trim() || v.length > max) return null;
  try {
    const u = new URL(v.trim());
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

export function notesFromLinks(l: ContactLinks): string | null {
  const lines = LABELS.flatMap(([k, label]) => { const u = safeUrl(l[k]); return u ? [`${label}: ${u}`] : []; });
  if (l.open24) lines.push(OPEN_24);
  return lines.length ? lines.join("\n") : null;
}

export function linksFromNotes(notes: string | null | undefined): ContactLinks {
  const out: ContactLinks = {};
  for (const line of (notes ?? "").split(/\r?\n/)) {
    if (line.trim() === OPEN_24) out.open24 = true;
    for (const [k, label] of LABELS) {
      if (out[k] || !line.startsWith(`${label}: `)) continue;
      const u = safeUrl(line.slice(label.length + 2));
      if (u) out[k] = u;
    }
  }
  return out;
}

/** Adds only the lines the notes don't have yet; nothing written by hand is touched. */
export function mergeNotes(notes: string | null | undefined, l: ContactLinks): string | null {
  const have = linksFromNotes(notes);
  const add = notesFromLinks(Object.fromEntries(Object.entries(l).filter(([k]) => !have[k as keyof ContactLinks])));
  return [notes?.trim(), add].filter(Boolean).join("\n") || null;
}

export const phoneKey = (p: string | null | undefined) => {
  const d = (p ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? d : null;
};
export function siteHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try { return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "") || null; } catch { return null; }
}

type Lead = Pick<Company, "name"> & Partial<Pick<Company, "email" | "phone" | "state" | "place_id">>;
/**
 * Already in the CRM? Same place, email or phone, or the same name in the same state. A name alone
 * isn't enough: there's a "Comfort Air" in most states.
 */
export function sameLead(a: Lead, b: Lead | (CompanyInput & Lead)): boolean {
  if (a.place_id && a.place_id === b.place_id) return true;
  if (a.email && b.email && a.email.toLowerCase() === b.email.toLowerCase()) return true;
  const pa = phoneKey(a.phone);
  if (pa && pa === phoneKey(b.phone)) return true;
  return a.name.trim().toLowerCase() === b.name.trim().toLowerCase() && (!a.state || !b.state || a.state.toUpperCase() === b.state.toUpperCase());
}
