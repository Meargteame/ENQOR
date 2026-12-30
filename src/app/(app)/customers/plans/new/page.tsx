import Link from "next/link";
import type { Metadata } from "next";
import { EmptyState, PageHeader, fmtPhone } from "@/components/ui";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Customer } from "@/lib/types";
import { plansPage } from "../_shared";

export const metadata: Metadata = { title: "Add a plan" };

export default async function NewPlanPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { ctx, denied } = await plansPage();
  if (denied) return denied;
  const q = ((await searchParams).q ?? "").replace(/[%,()"\\*]/g, "").trim().slice(0, 80);
  let found: Array<Pick<Customer, "id" | "name" | "phone" | "email" | "address">> = [];
  if (q) {
    const digits = q.replace(/\D/g, "");
    const any = [`name.ilike.%${q}%`, `email.ilike.%${q}%`, `address.ilike.%${q}%`, digits.length >= 3 ? `phone.ilike.%${digits}%` : null].filter(Boolean).join(",");
    found = (must(await adminDb().from("customers").select("id, name, phone, email, address").eq("org_id", ctx.org.id).or(any).order("name").limit(20), "customers") ?? []) as typeof found;
  }
  return (
    <div className="mx-auto max-w-[720px]">
      <PageHeader title="Add a plan" crumb={<Link href="/customers/plans" className="link">Maintenance plans</Link>} finding="Find the customer first. You fill in the plan on their page." />
      <form role="search" className="flex gap-2">
        <label htmlFor="plan-q" className="sr-only">Find a customer</label>
        <input id="plan-q" name="q" type="search" defaultValue={q} required autoFocus placeholder="Name, phone, email or address" className="input" />
        <button className="btn-primary">Find</button>
      </form>
      <div className="mt-5">
        {found.length ? (
          <ul className="divide-y divide-rule overflow-hidden rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
            {found.map((c) => (
              <li key={c.id}>
                <Link href={`/customers/${c.id}#plan-h`} className="block px-5 py-3.5 transition-colors hover:bg-paper">
                  <span className="block text-[15px] text-ink" style={{ fontWeight: 500 }}>{c.name || fmtPhone(c.phone) || c.email || "Unknown"}</span>
                  <span className="num block text-[13px] text-muted">{[fmtPhone(c.phone), c.address].filter(Boolean).join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : q ? (
          <EmptyState title="No customers match" action={<Link href="/customers/import" className="btn-secondary btn-sm">Import customers</Link>}>Try part of a name or number. New customers are added from your list, or when you add a lead.</EmptyState>
        ) : null}
      </div>
    </div>
  );
}
