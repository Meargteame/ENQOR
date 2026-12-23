"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import type { PlaceResult } from "@/lib/sales/places";
import type { SiteInfo, Unread } from "@/lib/sales/website";
import { addAllPlacesAction } from "../actions";
import { CompanyPhoto, ContactLinkList, PhoneLink } from "./bits";

export type FindRow = PlaceResult & { have: string | null };
type Seen = SiteInfo | "reading" | undefined;
const AT_ONCE = 4;
const CHECKS = [["email", "Email"], ["form", "Contact form"], ["photo", "Photo"], ["open24", "Says 24/7"]] as const;
type Check = (typeof CHECKS)[number][0];
const WHY: Record<Unread, string> = { robots: "Their website asks tools not to read it, so open it yourself.", refused: "Their website blocks automatic reading, so open it yourself.", down: "Their website didn’t answer." };

/** Listed details plus what the company's own website says; the website wins for email. */
export function combine(p: PlaceResult, s: Seen) {
  const site = s && s !== "reading" && s.ok ? s : null;
  return {
    email: site?.email ?? p.email ?? null,
    phone: p.phone ?? site?.phone ?? null,
    links: { form: site?.form, whatsapp: site?.whatsapp, facebook: p.facebook ?? site?.facebook, instagram: p.instagram ?? site?.instagram, photo: site?.photo, open24: site?.open24 ?? false },
  };
}

/** What gets saved. `read` says the website was already read here, so adding doesn't have to do it again. */
export function toAdd({ p, site, email, phone, links }: { p: PlaceResult; site: Seen } & ReturnType<typeof combine>, list?: string) {
  return { ...(list ? { list } : {}), place_id: p.place_id, name: p.name, phone, website: p.website, email, city: p.city, state: p.state, reviews: p.reviews, ...links, read: !!site && site !== "reading" && site.ok };
}

/** Results that fill themselves in: each website is read in the background, a few at a time. */
export function FindResults({ rows: found, more, summary, size = 24, list }: { rows: FindRow[]; more: string | null; summary: string; size?: number; /** What these companies are, when they come from a list added in the app. */ list?: string }) {
  const [sites, setSites] = useState<Record<string, Seen>>({});
  const [must, setMust] = useState<Check[]>([]);
  // TomTom alone can return hundreds at once: show, and read the websites of, one screenful at a time.
  const [count, setCount] = useState(size);
  const rows = useMemo(() => found.slice(0, count), [found, count]);
  const started = useRef<string | null>(null);
  const done = useRef(new Set<string>());
  const run = rows.map((r) => r.place_id).join();

  useEffect(() => {
    if (started.current === run) return;
    started.current = run;
    const queue = rows.filter((r) => r.website && !done.current.has(r.place_id));
    const next = async (): Promise<void> => {
      const r = queue.shift();
      if (!r || started.current !== run) return;
      setSites((s) => ({ ...s, [r.place_id]: "reading" }));
      const info = await fetch(`/crm/find/site?u=${encodeURIComponent(r.website!)}`).then((x) => (x.ok ? (x.json() as Promise<SiteInfo>) : undefined)).catch(() => undefined);
      done.current.add(r.place_id);
      setSites((s) => ({ ...s, [r.place_id]: info }));
      return next();
    };
    for (let i = 0; i < AT_ONCE; i++) void next();
  }, [run, rows]);

  const all = rows.map((p) => ({ p, site: sites[p.place_id], ...combine(p, sites[p.place_id]) }));
  const reading = all.filter((r) => r.site === "reading").length > 0;
  const shown = all.filter((r) => must.every((k) => (k === "email" ? r.email : r.links[k])));
  const fresh = shown.filter((r) => !r.p.have && (r.email || r.links.form || r.phone));
  const withEmail = all.filter((r) => r.email).length;
  const withForm = all.filter((r) => r.links.form).length;
  const withPhoto = all.filter((r) => r.links.photo).length;

  return (
    <div className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper/60 px-5 py-3 text-[13px] text-muted">
        <span aria-live="polite">
          {summary} Of the {rows.length} shown: {withEmail} with an email, {withForm} with a contact form, {withPhoto} with a photo{reading ? ". Still reading their websites…" : "."}
        </span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span>Found on their websites:</span>
          {CHECKS.map(([k, label]) => (
            <label key={k} className="flex items-center gap-1.5 text-ink"><input type="checkbox" checked={must.includes(k)} onChange={(e) => setMust((m) => (e.target.checked ? [...m, k] : m.filter((x) => x !== k)))} className="h-4 w-4 accent-[var(--color-ink)]" /> {label}</label>
          ))}
          {fresh.length > 1 ? (
            <form action={addAllPlacesAction}>
              <input type="hidden" name="places" value={JSON.stringify(fresh.map((r) => toAdd(r, list)))} />
              <SubmitButton pending="Adding…" className="btn-primary btn-sm">Add these {fresh.length}</SubmitButton>
            </form>
          ) : null}
        </div>
      </div>
      {shown.length ? (
        <ul>
          {shown.map(({ p, site, email, phone, links }, i) => (
            <li key={p.place_id} className={`flex flex-wrap items-start gap-x-4 gap-y-3 px-5 py-4 sm:flex-nowrap ${i ? "border-t border-line" : ""}`}>
              <CompanyPhoto name={p.name} photo={links.photo} size={72} />
              <div className="min-w-0 flex-1 basis-[200px]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[15px] text-ink" style={{ fontWeight: 500 }}>{p.name}</span>
                  {links.open24 ? <Badge tone="info">Says 24/7</Badge> : null}
                  {!p.website ? <Badge tone="warning">No website</Badge> : null}
                </div>
                <div className="text-[13px] text-faint">
                  {p.address}{p.miles !== null && p.miles !== undefined && p.miles >= 1 ? ` · ${Math.round(p.miles)} mi away` : ""}
                  {p.reviews !== null ? ` · ${p.rating ? `${p.rating}★, ` : ""}${p.reviews} reviews` : ""}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-muted">
                  {phone ? <PhoneLink phone={phone} /> : null}
                  {email ? <a className="link break-all" href={`mailto:${email}`}>{email}</a> : null}
                  {p.website ? <a href={p.website} target="_blank" rel="noopener noreferrer" className="link whitespace-nowrap">Website ↗</a> : null}
                  <ContactLinkList links={links} />
                  {site && site !== "reading" && !site.ok && site.why ? <span className="text-[13px] text-faint">{WHY[site.why]}</span> : null}
                  {site === "reading" ? <span className="text-[13px] text-faint">Reading their website…</span> : null}
                  <a className="text-[13px] whitespace-nowrap text-faint hover:text-ink" href={`https://www.google.com/maps/search/${encodeURIComponent(`${p.name} ${p.address}`)}`} target="_blank" rel="noopener noreferrer">Google reviews ↗</a>
                </div>
              </div>
              {p.have ? (
                <Link href={`/crm/companies/${p.have}`} className="btn-secondary btn-sm">In CRM ✓</Link>
              ) : (
                <form action={addAllPlacesAction}>
                  <input type="hidden" name="places" value={JSON.stringify([toAdd({ p, site, email, phone, links }, list)])} />
                  <SubmitButton pending="Adding…" className="btn-primary btn-sm">Add</SubmitButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-6 text-[14px] text-muted">None of these match{reading ? " yet. Their websites are still being read." : ". Untick a box, or look at more results."}</p>
      )}
      {found.length > rows.length ? (
        <div className="border-t border-line px-5 py-3 text-right">
          <button type="button" className="btn-secondary btn-sm" onClick={() => setCount((n) => n + size)}>Show more</button>
        </div>
      ) : more ? (
        <div className="border-t border-line px-5 py-3 text-right">
          <Link href={more} className="btn-secondary btn-sm">More results →</Link>
        </div>
      ) : null}
    </div>
  );
}
