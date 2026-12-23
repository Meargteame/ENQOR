"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import type { PlaceResult } from "@/lib/sales/places";
import type { SiteInfo, Unread } from "@/lib/sales/website";
import { addAllPlacesAction, addPlaceAction } from "../actions";
import { CompanyPhoto, ContactLinkList, PhoneLink } from "./bits";

export type FindRow = PlaceResult & { have: string | null };
type Seen = SiteInfo | "reading" | undefined;
const AT_ONCE = 4;
const PER_SCREEN = 24;
const WHY: Record<Unread, string> = { robots: "Their website asks tools not to read it, so open it yourself.", refused: "Their website blocks automatic reading, so open it yourself.", down: "Their website didn’t answer." };
const FIELDS = ["place_id", "name", "phone", "website", "email", "city", "state", "reviews", "facebook", "instagram"] as const;

/** Listed details plus what the company's own website says; the website wins for email. */
export function combine(p: PlaceResult, s: Seen) {
  const site = s && s !== "reading" && s.ok ? s : null;
  return {
    email: site?.email ?? p.email ?? null,
    phone: p.phone ?? site?.phone ?? null,
    links: { form: site?.form, whatsapp: site?.whatsapp, facebook: p.facebook ?? site?.facebook, instagram: p.instagram ?? site?.instagram, photo: site?.photo, open24: site?.open24 ?? false },
  };
}

/** Results that fill themselves in: each website is read in the background, a few at a time. */
export function FindResults({ rows: found, more, summary }: { rows: FindRow[]; more: string | null; summary: string }) {
  const [sites, setSites] = useState<Record<string, Seen>>({});
  const [emailOnly, setEmailOnly] = useState(false);
  const [open24, setOpen24] = useState(false);
  // TomTom alone can return hundreds at once: show, and read the websites of, one screenful at a time.
  const [count, setCount] = useState(PER_SCREEN);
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
  const shown = all.filter((r) => (!emailOnly || r.email) && (!open24 || r.links.open24));
  const fresh = shown.filter((r) => !r.p.have && (r.email || r.links.form || r.phone));
  const withEmail = all.filter((r) => r.email).length;

  return (
    <div className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper/60 px-5 py-3 text-[13px] text-muted">
        <span aria-live="polite">
          {summary} {withEmail === rows.length && withEmail > 1 ? `All ${withEmail} shown have` : `${withEmail} of the ${rows.length} shown ${withEmail === 1 ? "has" : "have"}`} an email{reading ? ", still reading their websites…" : "."}
        </span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-1.5 text-ink"><input type="checkbox" checked={emailOnly} onChange={(e) => setEmailOnly(e.target.checked)} className="h-4 w-4 accent-[var(--color-ink)]" /> Has an email</label>
          <label className="flex items-center gap-1.5 text-ink"><input type="checkbox" checked={open24} onChange={(e) => setOpen24(e.target.checked)} className="h-4 w-4 accent-[var(--color-ink)]" /> Says 24/7</label>
          {fresh.length > 1 ? (
            <form action={addAllPlacesAction}>
              <input type="hidden" name="places" value={JSON.stringify(fresh.map(({ p, email, phone, links }) => ({ ...p, email, phone, facebook: links.facebook, instagram: links.instagram })))} />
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
                <form action={addPlaceAction}>
                  {FIELDS.map((k) => {
                    const v = k === "email" ? email : k === "phone" ? phone : k === "facebook" ? links.facebook : k === "instagram" ? links.instagram : p[k];
                    return <input key={k} type="hidden" name={k} value={v === null || v === undefined ? "" : String(v)} />;
                  })}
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
          <button type="button" className="btn-secondary btn-sm" onClick={() => setCount((n) => n + PER_SCREEN)}>Show more</button>
        </div>
      ) : more ? (
        <div className="border-t border-line px-5 py-3 text-right">
          <Link href={more} className="btn-secondary btn-sm">More results →</Link>
        </div>
      ) : null}
    </div>
  );
}
