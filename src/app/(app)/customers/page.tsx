import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { leadScope } from "@/lib/permissions";
import { adminDb } from "@/lib/supabase/admin";
import { customerImports } from "@/lib/customer-import";
import { plansReady } from "@/lib/workflows/plans";
import { campaigns } from "@/lib/workflows/winback";
import type { Customer } from "@/lib/types";
import { EmptyState, PageHeader, StatTiles, fmtPhone, money } from "@/components/ui";
import { LeadAvatar } from "../leads/_components/shared";
import { EnquiryDots, fmtDay, summarize, type CustomerLead } from "./_components/shared";

export const metadata: Metadata = { title: "Customers" };

const LIMIT = 300;

const TileIcon = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { org, user, perms, membership } = await requireMember();
  const [canImport, canWinBack, canPlan] = await Promise.all([
    perms.editCustomers && customerImports(org.id).then((x) => x !== null),
    membership.role !== "staff" && campaigns(org.id).then((x) => x !== null),
    perms.editCustomers && plansReady(org.id),
  ]);
  const scope = leadScope(perms, user.id);
  const { q } = await searchParams;
  const db = adminDb();

  let query = db.from("customers").select("*").eq("org_id", org.id).order("created_at", { ascending: false }).limit(LIMIT);
  if (q) {
    const term = q.replace(/[%,()]/g, "");
    const digits = term.replace(/\D/g, "");
    query = query.or(
      [`name.ilike.%${term}%`, `email.ilike.%${term}%`, `address.ilike.%${term}%`, digits.length >= 3 ? `phone.ilike.%${digits}%` : null].filter(Boolean).join(","),
    );
  }
  const leadsQ = db.from("leads").select("id, customer_id, status, created_at, job_value, quote_amount, service_type").eq("org_id", org.id).not("customer_id", "is", null);
  const [{ data: customerRows }, { data: leadRows }, { count }] = await Promise.all([
    query,
    (scope ? leadsQ.or(scope) : leadsQ).limit(5000),
    db.from("customers").select("id", { count: "exact", head: true }).eq("org_id", org.id),
  ]);
  // Staff limited to their own leads only see customers behind those leads.
  const customers = ((customerRows ?? []) as Customer[]).filter((c) => !scope || (leadRows ?? []).some((l) => l.customer_id === c.id));
  const byCustomer = new Map<string, CustomerLead[]>();
  for (const l of (leadRows ?? []) as CustomerLead[]) {
    const list = byCustomer.get(l.customer_id!) ?? [];
    list.push(l);
    byCustomer.set(l.customer_id!, list);
  }

  // Business-wide totals (not affected by the search).
  const all = [...byCustomer.values()].map(summarize);
  // Imported customers may not have an enquiry yet.
  const totalCustomers = scope ? byCustomer.size : count ?? byCustomer.size;
  const returning = all.filter((s) => s.count > 1).length;
  const lifetime = all.reduce((s, x) => s + x.bookedValue, 0);
  const withOpen = all.filter((s) => s.open > 0).length;

  const rows = customers
    .map((c) => ({ c, s: summarize(byCustomer.get(c.id) ?? []) }))
    .sort((a, b) => (b.s.last ?? b.c.created_at).localeCompare(a.s.last ?? a.c.created_at));

  return (
    <div>
      <PageHeader
        title="Customers"
        actions={
          canImport || canWinBack || canPlan ? (
            <>
              {canPlan ? <Link href="/customers/plans" className="btn-secondary btn-sm">Maintenance plans</Link> : null}
              {canWinBack ? <Link href="/customers/win-back" className="btn-secondary btn-sm">Win-back texts</Link> : null}
              {canImport ? <Link href="/customers/import" className="btn-secondary btn-sm">Import customers</Link> : null}
            </>
          ) : null
        }
        finding={
          totalCustomers ? (
            <>
              <span className="text-ink" style={{ fontWeight: 500 }}>
                {totalCustomers.toLocaleString("en-US")} {totalCustomers === 1 ? "customer" : "customers"}
              </span>
              {" · "}
              {returning ? `${returning} came back more than once` : "nobody has come back twice yet"}
            </>
          ) : (
            "Every enquiry creates or updates a customer here."
          )
        }
      />

      <div className="space-y-8">
        <StatTiles
          items={[
            {
              label: "Customers",
              tone: "new",
              icon: <TileIcon d="M2.5 7.5 8 3l5.5 4.5V13a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5Z" />,
              value: totalCustomers.toLocaleString("en-US"),
              hint: "Matched by phone or email",
            },
            {
              label: "Returning",
              tone: "repeat",
              icon: <TileIcon d="M3 8a5 5 0 0 1 8.5-3.5L13 6M13 3v3h-3M13 8a5 5 0 0 1-8.5 3.5L3 10M3 13v-3h3" />,
              value: returning,
              hint: totalCustomers ? `${Math.round((returning / totalCustomers) * 100)}% enquired more than once` : "—",
            },
            {
              label: "Open enquiries",
              tone: withOpen ? "wait" : "calm",
              icon: <TileIcon d="M3 2.5h2.5l1.2 3-1.5 1a8 8 0 0 0 4.3 4.3l1-1.5 3 1.2V13a1 1 0 0 1-1 1A11.5 11.5 0 0 1 2 3.5a1 1 0 0 1 1-1Z" />,
              value: withOpen,
              hint: "Customers with something in progress",
            },
            {
              label: "Booked, all time",
              tone: "money",
              icon: <TileIcon d="m3.5 8.5 3 3 6-7" />,
              value: money(lifetime),
              hint: (() => {
                const n = all.reduce((sum, x) => sum + x.bookedCount, 0);
                return `${n} ${n === 1 ? "job" : "jobs"}`;
              })(),
            },
          ]}
        />

        <section aria-labelledby="cust-h" className="space-y-4">
          <h2 id="cust-h" className="sr-only">
            All customers
          </h2>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <form className="relative w-full sm:w-96" role="search">
              <label htmlFor="cust-search" className="sr-only">
                Search customers
              </label>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint">
                <circle cx="7" cy="7" r="4.5" />
                <path d="M10.5 10.5L14 14" />
              </svg>
              <input id="cust-search" name="q" type="search" defaultValue={q} placeholder="Search name, phone, email or address" className="input pl-9" />
            </form>
            <span className="num text-[13px] text-faint">
              {rows.length} {rows.length === 1 ? "customer" : "customers"}
              {q ? ` matching “${q}”` : ""}
              {q ? (
                <>
                  {" · "}
                  <Link href="/customers" className="link">
                    Clear
                  </Link>
                </>
              ) : null}
            </span>
          </div>

          {rows.length ? (
            <div className="overflow-hidden rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
              <div
                className="hidden border-b border-line px-5 pt-3.5 pb-2.5 text-[13px] text-faint md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_9rem_8rem_8rem] md:gap-x-4"
                role="presentation"
              >
                <span>Customer</span>
                <span>Address</span>
                <span>Enquiries</span>
                <span className="text-right">Last enquiry</span>
                <span className="text-right">Booked</span>
              </div>
              <ul className="divide-y divide-rule">
                {rows.map(({ c, s }) => (
                  <li key={c.id}>
                    <Link
                      href={`/customers/${c.id}`}
                      className="group block px-5 py-3 transition-colors hover:bg-paper md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_9rem_8rem_8rem] md:items-center md:gap-x-4"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <LeadAvatar lead={{ name: c.name, source: "other" }} badge={false} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-ink group-hover:underline" style={{ fontWeight: 500 }}>
                              {c.name || fmtPhone(c.phone) || c.email || "Unknown"}
                            </span>
                            {s.count > 1 ? (
                              <span className="rounded-full bg-[#ebe3fb] px-2 text-[11px] leading-5 text-[#5b3fa8]" style={{ fontWeight: 500 }}>
                                Returning
                              </span>
                            ) : null}
                          </div>
                          <div className="num truncate text-[13px] text-faint">{[fmtPhone(c.phone), c.email].filter(Boolean).join(" · ") || "No contact details"}</div>
                        </div>
                      </div>
                      <span className="mt-1.5 block truncate pl-12 text-[14px] text-muted md:mt-0 md:pl-0">{c.address || <span className="text-faint">—</span>}</span>
                      <span className="mt-1.5 flex items-center gap-2 pl-12 md:mt-0 md:pl-0">
                        <EnquiryDots leads={s.leads} />
                        <span className="num text-[13px] text-faint">{s.count}</span>
                      </span>
                      <span className="num hidden text-right text-[14px] text-muted md:block">{fmtDay(s.last, org.timezone)}</span>
                      <span className={`num hidden text-right text-[14px] md:block ${s.bookedValue ? "text-positive" : "text-faint"}`} style={{ fontWeight: s.bookedValue ? 500 : 400 }}>
                        {s.bookedValue ? money(s.bookedValue) : "—"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : q ? (
            <EmptyState
              title="No customers match"
              action={
                <Link href="/customers" className="btn-secondary btn-sm">
                  Show all customers
                </Link>
              }
            >
              Try part of a name, phone number, email or street.
            </EmptyState>
          ) : (
            <EmptyState title="No customers yet" action={canImport ? <Link href="/customers/import" className="btn-secondary btn-sm">Import past customers</Link> : null}>Customers appear here automatically when someone calls, texts or fills in your enquiry form.</EmptyState>
          )}
          {customers.length === LIMIT ? <p className="text-[13px] text-faint">Showing the newest {LIMIT} of {totalCustomers.toLocaleString("en-US")}. Search to find others.</p> : null}
        </section>
      </div>
    </div>
  );
}
