/**
 * Gets the day's emails ready to read: companies already in the CRM first, then good fits from the
 * company list, which it adds to Companies. It fills in what their website shows and is still empty,
 * and notes where each thing came from. It never writes over anything, deletes anything or sends.
 */
import "server-only";
import { resolveMx } from "node:dns/promises";
import { knownCheck } from "./browse";
import { FOUND_SOURCE, notesFromLinks, siteHost } from "./contact";
import { followUpEmail, loggedSubject, repliesUrl } from "./daily";
import { activitiesFor, createCompany, getCompany, getSettings, listCompanies, logActivity, updateCompany } from "./data";
import { goodFits, memo } from "./directory";
import { findFacts, sameBusiness, type Fact, type Found } from "./email-facts";
import { assembleEmail, openingFromFacts } from "./email-writer";
import { pickEmail } from "./emails";
import { ASSISTANT, FILLED_IN, LOOKED, cleanInput, isOptedOut, localDate, type Company, type CompanyInput, type SalesSettings } from "./model";
import { mapListed, type PlaceResult } from "./places";
import { readSiteText } from "./website";

export type Prepared = {
  key: string;
  kind: "email" | "followup";
  /** In the CRM already, or only on the company list so far. */
  id: string | null; place_id: string | null;
  /** Its place on the company list, to go on from there next time. */
  at: number | null;
  name: string; where: string; website: string | null; to: string;
  subject: string; body: string;
  used: Fact[]; notes: string[];
  /** Where to look for an answer before writing a second time. */
  replies: string | null;
};

const NOT_CONFIRMED = "Not sure this one went: ";
export const unsureNote = (subject: string) => `${NOT_CONFIRMED}${subject}`;

export const goodList = (): PlaceResult[] => memo("", "good-places", () => goodFits().map(mapListed));
const byPlace = () => memo("", "good-by-place", () => new Map(goodList().map((p) => [p.place_id, p])));

/** What a company from the list looks like in the CRM. Null when it isn't on the list. */
export function fromList(placeId: string, email: string): CompanyInput | null {
  const p = byPlace().get(placeId);
  return p ? cleanInput({ place_id: p.place_id, name: p.name, phone: p.phone, website: p.website, email, city: p.city, state: p.state, source: FOUND_SOURCE, notes: notesFromLinks({ facebook: p.facebook, instagram: p.instagram }) }) : null;
}

const mail = new Map<string, boolean>();
/** The address's domain can receive mail. Gmail pauses an account whose emails keep bouncing. */
export async function takesMail(email: string): Promise<boolean> {
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain) return false;
  const had = mail.get(domain);
  if (had !== undefined) return had;
  try {
    const ok = (await resolveMx(domain)).some((r) => !!r.exchange);
    mail.set(domain, ok);
    return ok;
  } catch (e) {
    const gone = ["ENOTFOUND", "ENODATA"].includes((e as { code?: string }).code ?? "");
    if (gone) mail.set(domain, false);
    // A slow answer says nothing about the address.
    return !gone;
  }
}

const month = () => Number(localDate(new Date(), "America/Chicago").slice(5, 7));
const NOTHING: Found = { facts: [] };
const place = (c: { city: string | null; state: string | null }) => [c.city, c.state].filter(Boolean).join(", ");

const page = (url: string) => { try { return new URL(url).pathname.replace(/\/$/, "") || "home page"; } catch { return "website"; } };
/** What the website adds to a record that's still empty there, and the words that say where it's from. */
export function fillIn(c: Pick<Company, "owner_name" | "email" | "notes">, found: Pick<Found, "owner" | "facts">, email: string | null): { patch: Partial<Company>; said: string } | null {
  const patch: Partial<Company> = {}, said: string[] = [];
  const owner = found.facts.find((f) => f.kind === "owner");
  if (!c.owner_name && found.owner && owner) { patch.owner_name = found.owner; said.push(`owner ${found.owner} (“${owner.quote}”, ${page(owner.url)})`); }
  if (!c.email && email) { patch.email = email; said.push(`email ${email}`); }
  const about = found.facts.filter((f) => f.say && ["hours", "emergency", "since", "towns"].includes(f.kind)).map((f) => `“${f.quote}”`);
  if (!c.notes && about.length) { patch.notes = `Their website says: ${about.join(" · ")}`.slice(0, 1000); said.push("a note on what it says"); }
  return said.length ? { patch, said: `${FILLED_IN}${said.join("; ")}.` } : null;
}
async function save(id: string, f: ReturnType<typeof fillIn>) {
  if (!f) return;
  await updateCompany(id, f.patch);
  await logActivity(id, "note", f.said, ASSISTANT);
}

/** The next email for a company in the CRM. Null when it was answered, lost or emailed in the meantime. */
export async function prepareExisting(id: string): Promise<Prepared | null> {
  const [c, s, acts] = await Promise.all([getCompany(id), getSettings(), activitiesFor(id)]);
  if (!c || isOptedOut(c) || (c.stage !== "prospect" && c.stage !== "emailed")) return null;
  // Looked for an email once already and found none.
  if (!c.email && (c.stage !== "prospect" || acts.some((a) => a.type === "note" && a.body?.startsWith(LOOKED)))) return null;
  const base = { key: c.id, id: c.id, place_id: c.place_id, at: null, name: c.name, where: place(c), website: c.website, to: c.email ?? "" };
  const notes: string[] = [];
  const doubt = acts.find((a) => a.type === "note" && a.body?.startsWith(NOT_CONFIRMED));
  if (doubt) notes.push("This one may have gone already. Look in Gmail's Sent folder before you send it.");
  if (c.stage === "emailed") {
    const first = acts.find((a) => a.type === "email");
    const subject = loggedSubject(first);
    return { ...base, kind: "followup", ...followUpEmail(c, first ? { at: first.at, subject } : null, s), used: [], notes, replies: repliesUrl(base.to, subject) };
  }
  const site = c.website ? await readSiteText(c.website) : null;
  const found = site?.ok ? findFacts(site.pages, c.name) : NOTHING;
  const moved = site?.movedTo && !sameBusiness(c.name, site.movedTo) ? site.movedTo : null;
  if (site?.ok && !moved) {
    const never = (await listCompanies()).some((x) => x.id !== c.id && !!site.email && x.email?.toLowerCase() === site.email);
    await save(c.id, fillIn(c, found, never ? null : site.email));
    if (!c.email && site.email && !never && (await takesMail(site.email))) base.to = site.email;
  }
  if (!base.to) {
    if (site?.ok) await logActivity(c.id, "note", `${LOOKED}. Try their contact form or call them.`, ASSISTANT);
    return null;
  }
  // A name ENQOR filled in earlier still says so, because it's only as good as the website.
  if (c.owner_name && acts.some((a) => a.type === "note" && a.body?.startsWith(FILLED_IN) && a.body.includes(`owner ${c.owner_name}`))) notes.push(`The name ${c.owner_name} is from their website.`);
  const e = assembleEmail(c, openingFromFacts(c, moved ? NOTHING : found, month()), found, s, "rules", moved);
  if (site && !site.ok) notes.push("Their website couldn't be read, so this is the general version.");
  return { ...base, kind: "email", subject: e.subject, body: e.body, used: e.used, notes: [...notes, ...e.notes.filter((n) => !(site && !site.ok && n.startsWith("Nothing on their website")))], replies: null };
}

const hosts = (all: Company[]) => new Set(all.map((c) => siteHost(c.website)).filter((h): h is string => !!h));

/** Reads one company's website and writes to them, or passes: closed or moved site, no working email, or calls already answered around the clock. */
async function prepareListed(p: PlaceResult, at: number, s: SalesSettings, known: (c: { name: string; email: string }) => boolean): Promise<{ email: Prepared; found: Found } | null> {
  const site = await readSiteText(p.website);
  if (!site.ok || (site.movedTo && !sameBusiness(p.name, site.movedTo))) return null;
  const found = findFacts(site.pages, p.name);
  if (found.answered) return null;
  const to = site.email ?? (p.email ? pickEmail([p.email.toLowerCase()], p.website) : null);
  if (!to || known({ name: p.name, email: to }) || !(await takesMail(to))) return null;
  const c = { name: p.name, owner_name: null, city: p.city, source: FOUND_SOURCE };
  const e = assembleEmail(c, openingFromFacts(c, found, month()), found, s, "rules");
  return { found, email: { key: p.place_id, kind: "email", id: null, place_id: p.place_id, at, name: p.name, where: place(p), website: p.website, to, subject: e.subject, body: e.body, used: e.used, notes: e.notes, replies: null } };
}

const AT_ONCE = 6;
/**
 * The next few good fits from the list that aren't in the CRM, written and ready, and added to
 * Companies. At most `need`, so Companies only gets what the day's number asks for. `next` is where to
 * go on, null at the end.
 */
export async function prepareFromList(from: number, need = AT_ONCE, deadline = Date.now() + 25_000): Promise<{ ready: Prepared[]; next: number | null }> {
  const [companies, s] = await Promise.all([listCompanies(), getSettings()]);
  const sites = hosts(companies);
  const list = goodList();
  let known = knownCheck(companies);
  let i = Math.max(0, Math.floor(from) || 0);
  const ready: Prepared[] = [];
  while (i < list.length && !ready.length && Date.now() < deadline) {
    const batch: Array<[PlaceResult, number]> = [];
    for (; i < list.length && batch.length < AT_ONCE; i++) if (!known(list[i]) && !sites.has(siteHost(list[i].website) ?? "")) batch.push([list[i], i]);
    const written = (await Promise.all(batch.map(([p, at]) => prepareListed(p, at, s, (c) => known({ ...c, state: p.state })).catch(() => null)))).filter((w) => w !== null);
    for (const { email, found } of written) {
      if (ready.length >= need) { i = email.at!; break; }
      const input = fromList(email.place_id!, email.to);
      // Two listings of one company can share an address: the first one in is the one that stays.
      if (!input || known({ ...input, state: input.state ?? null, email: email.to })) continue;
      const id = await createCompany(input, ASSISTANT).catch(() => null);
      if (!id) continue;
      companies.push({ ...input, id } as Company);
      known = knownCheck(companies);
      await save(id, fillIn({ owner_name: null, email: email.to, notes: input.notes ?? null }, found, null));
      ready.push({ ...email, key: id, id });
    }
  }
  return { ready, next: i < list.length ? i : null };
}
