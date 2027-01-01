import Link from "next/link";
import { hasFeature } from "@/lib/plan-gates";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { canSeeLead } from "@/lib/permissions";
import { adminDb } from "@/lib/supabase/admin";
import { SERVICE_LABEL, SOURCE_LABEL, type Customer, type Lead } from "@/lib/types";
import { Badge, StatTiles, StatusBadge, fmtPhone, money } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { isOptedOut } from "@/lib/workflows/engine";
import { planOf } from "@/lib/workflows/plans";
import { saveCustomer, setMarketingConsent } from "../../actions";
import { LeadAvatar, ServiceIcon, SourceIcon } from "../../leads/_components/shared";
import { PlanPanel } from "./plan-panel";
import { STATUS_DOT, fmtDay, summarize } from "../_components/shared";

export const metadata: Metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { org, user, perms } = await requireMember();
  const db = adminDb();
  const { data } = await db.from("customers").select("*").eq("id", id).eq("org_id", org.id).maybeSingle();
  if (!data) notFound();
  const c = data as Customer;
  const { data: leadRows } = await db.from("leads").select("*").eq("customer_id", c.id).eq("org_id", org.id).order("created_at", { ascending: false });
  const leads = ((leadRows ?? []) as Lead[]).filter((l) => canSeeLead(perms, user.id, l));
  if (!perms.allLeads && !leads.length) notFound();
  const s = summarize(leads);
  // The columns arrive with the import's migration.
  const consent = perms.editCustomers && "marketing_ok_at" in c;
  const [stopped, plan] = await Promise.all([consent && c.phone ? isOptedOut(org.id, c.phone) : false, perms.editCustomers && hasFeature(org, "maintenancePlans") ? planOf(org.id, c.id) : undefined]);
  const title = c.name || fmtPhone(c.phone) || c.email || "Unknown customer";

  return (
    <div className="space-y-7">
      <header className="space-y-4">
        <nav aria-label="Breadcrumb" className="text-[13px] text-faint">
          <Link href="/customers" className="hover:text-ink">
            Customers
          </Link>
          <span className="px-2" aria-hidden>
            /
          </span>
          <span className="text-muted" aria-current="page">
            {title}
          </span>
        </nav>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <LeadAvatar lead={{ name: c.name, source: "other" }} size={56} badge={false} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="page-title min-w-0 break-words">{title}</h1>
                {s.count > 1 ? (
                  <span className="rounded-full bg-[#ebe3fb] px-2.5 text-[12px] leading-6 text-[#5b3fa8]" style={{ fontWeight: 500 }}>
                    Returning customer
                  </span>
                ) : null}
              </div>
              <ul className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-muted">
                {c.phone ? (
                  <li>
                    <a className="link num" href={`tel:${c.phone}`}>
                      {fmtPhone(c.phone)}
                    </a>
                  </li>
                ) : null}
                {c.email ? (
                  <li className="min-w-0 break-all">
                    <a className="link" href={`mailto:${c.email}`}>
                      {c.email}
                    </a>
                  </li>
                ) : null}
                {c.address ? <li>{c.address}</li> : null}
                {c.last_service_on ? <li>Last service <span className="num">{fmtDay(`${c.last_service_on}T12:00:00Z`, org.timezone)}</span></li> : null}
                {plan ? <li>On a maintenance plan</li> : null}
                {c.marketing_ok_at ? <li title={c.marketing_ok_source ?? undefined}>Agreed to marketing texts</li> : null}
                <li className="text-faint">Customer since {fmtDay(s.first ?? c.created_at, org.timezone)}</li>
              </ul>
            </div>
          </div>
          {c.phone ? (
            <a href={`tel:${c.phone}`} className="btn-primary w-full sm:w-auto">
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                <path d="M3 2.5h2.5l1.2 3-1.5 1a8 8 0 0 0 4.3 4.3l1-1.5 3 1.2V13a1 1 0 0 1-1 1A11.5 11.5 0 0 1 2 3.5a1 1 0 0 1 1-1Z" />
              </svg>
              Call <span className="num">{fmtPhone(c.phone)}</span>
            </a>
          ) : null}
        </div>
      </header>

      <StatTiles
        items={[
          { label: "Enquiries", tone: s.count > 1 ? "repeat" : "new", value: s.count, hint: s.open ? `${s.open} still open` : "None open" },
          { label: "Jobs booked", tone: s.bookedCount ? "money" : "calm", value: s.bookedCount, hint: s.bookedCount ? `of ${s.count} enquiries` : "Nothing booked yet" },
          { label: "Lifetime value", tone: s.bookedValue ? "money" : "calm", value: money(s.bookedValue), hint: "Booked job value" },
          { label: "Last enquiry", tone: "calm", value: <span className="text-[26px] lg:text-[30px]">{fmtDay(s.last, org.timezone)}</span>, hint: s.first ? `First on ${fmtDay(s.first, org.timezone)}` : "—" },
        ]}
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {/* History: one card per enquiry on a vertical track, newest first. */}
        <section aria-labelledby="hist-h">
          <h2 id="hist-h" className="h2 mb-3">
            History
          </h2>
          {leads.length ? (
            <ol className="relative space-y-3 pl-7 before:absolute before:top-3 before:bottom-3 before:left-[9px] before:w-px before:bg-line">
              {leads.map((l) => {
                const value = l.status === "booked" ? (l.job_value ?? l.quote_amount) : l.quote_amount;
                return (
                  <li key={l.id} className="relative">
                    <span aria-hidden className={`absolute top-5 -left-7 h-[19px] w-[19px] rounded-full border-[3px] border-ground ${STATUS_DOT[l.status]}`} />
                    <Link href={`/leads/${l.id}`} className="group block rounded-[14px] bg-surface p-4 shadow-[0_0_0_1px_var(--color-line)] transition-shadow hover:shadow-[0_0_0_1px_var(--color-line),0_6px_16px_-8px_rgb(37_37_37/0.2)]">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <span className="flex items-center gap-2 text-[15px] text-ink group-hover:underline" style={{ fontWeight: 500 }}>
                          <ServiceIcon type={l.service_type} className="text-muted" />
                          {SERVICE_LABEL[l.service_type]}
                        </span>
                        <StatusBadge status={l.status} />
                        {l.urgency === "emergency" ? <Badge tone="negative">Urgent</Badge> : null}
                        <span className="num ml-auto text-[13px] text-faint">{fmtDay(l.created_at, org.timezone)}</span>
                      </div>
                      {l.message ? <p className="mt-2 line-clamp-2 text-[14px] text-muted">{l.message}</p> : null}
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-faint">
                        <span className="flex items-center gap-1.5">
                          <SourceIcon source={l.source} />
                          {SOURCE_LABEL[l.source]}
                        </span>
                        {l.status === "lost" && l.lost_reason ? <span>Lost: {l.lost_reason.replace(/_/g, " ")}</span> : null}
                        {value ? (
                          <span
                            className={`num rounded-full px-2 leading-5 ${l.status === "booked" ? "bg-positive-bg text-positive" : "bg-raised text-ink"}`}
                            style={{ fontWeight: 500 }}
                          >
                            {l.status === "booked" ? "Booked" : "Quoted"} {money(Number(value))}
                          </span>
                        ) : null}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="text-[14px] text-muted">No enquiries linked to this customer.</p>
          )}
        </section>

        <div className="space-y-6">
        {plan !== undefined ? <PlanPanel customer={c} plan={plan} org={org} stopped={stopped} /> : null}
        {/* Details */}
        <section aria-labelledby="det-h" className="rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
          <form action={saveCustomer.bind(null, c.id)}>
            <fieldset disabled={!perms.editCustomers} className="min-w-0">
            <div className="space-y-4 p-5">
              <div>
                <h2 id="det-h" className="h2">
                  Details
                </h2>
                <p className="mt-0.5 text-[13px] text-faint">Shared by every enquiry from this customer.</p>
              </div>
              <Field label="Name" name="name" value={c.name} />
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                <Field label="Phone" name="phone" value={fmtPhone(c.phone)} type="tel" />
                <Field label="Email" name="email" value={c.email} type="email" />
              </div>
              <Field label="Address" name="address" value={c.address} />
              <div>
                <label className="label" htmlFor="c-equipment">
                  Equipment
                </label>
                <textarea id="c-equipment" name="equipment" rows={2} defaultValue={c.equipment ?? ""} className="textarea" placeholder="e.g. Carrier furnace (2014), Trane AC (2019)" />
              </div>
              <div>
                <label className="label" htmlFor="c-notes">
                  Notes
                </label>
                <textarea id="c-notes" name="notes" rows={3} defaultValue={c.notes ?? ""} className="textarea" placeholder="Gate code, pets, best time to call…" />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 rounded-b-[18px] border-t border-line bg-paper px-5 py-3">
              {perms.editCustomers ? (
                <SubmitButton pending="Saving…">Save details</SubmitButton>
              ) : (
                <span className="text-[13px] text-faint">Only owners and admins can edit customer records here.</span>
              )}
            </div>
            </fieldset>
          </form>
        </section>
        {consent ? (
          <section aria-labelledby="mkt-h" className="rounded-[18px] bg-surface p-5 shadow-[0_0_0_1px_var(--color-line)]">
            <h2 id="mkt-h" className="h2">Marketing texts</h2>
            {stopped ? (
              <p className="mt-1 text-[14px] text-muted">They replied STOP, so they get no texts. Only they can undo that, by texting START.</p>
            ) : c.marketing_ok_at ? (
              <form action={setMarketingConsent.bind(null, c.id)}>
                <p className="mt-1 text-[14px] text-ink">Agreed on {fmtDay(c.marketing_ok_at, org.timezone)}</p>
                {c.marketing_ok_source ? <p className="mt-0.5 text-[14px] text-muted">{c.marketing_ok_source}</p> : null}
                <div className="mt-4"><SubmitButton className="btn-secondary btn-sm" pending="Removing…">Remove</SubmitButton></div>
              </form>
            ) : (
              <form action={setMarketingConsent.bind(null, c.id)}>
                <p className="mt-1 mb-3 text-[14px] text-muted">No yes on file, so they get no win-back texts. Add one only if they agreed in writing.</p>
                <label htmlFor="mkt-how" className="label">How did they agree?</label>
                <input id="mkt-how" name="how" required maxLength={200} className="input" placeholder="Signed our service agreement, June 2025" />
                <div className="mt-3"><SubmitButton className="btn-secondary btn-sm" pending="Saving…">Record their yes</SubmitButton></div>
              </form>
            )}
          </section>
        ) : null}
        </div>
      </div>
    </div>
  );
}

function Field({ label, name, value, type = "text" }: { label: string; name: string; value: string | null; type?: string }) {
  return (
    <div>
      <label className="label" htmlFor={`c-${name}`}>
        {label}
      </label>
      <input id={`c-${name}`} name={name} type={type} defaultValue={value ?? ""} className="input" />
    </div>
  );
}
