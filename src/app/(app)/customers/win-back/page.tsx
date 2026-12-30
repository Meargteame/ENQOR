import Link from "next/link";
import { EmptyState, PageHeader, fmtDateTime, money } from "@/components/ui";
import { campaignStats } from "@/lib/workflows/winback";
import { winbackPage } from "./guard";
import { StatusLabel } from "./status-label";

export const metadata = { title: "Win-back texts" };
const n = (x: number) => x.toLocaleString("en-US");

export default async function WinbackPage() {
  const { ctx, list, denied } = await winbackPage();
  if (denied) return denied;
  const stats = list.length ? await campaignStats(ctx.org.id) : new Map();
  const open = list.some((c) => c.status === "sending" || c.status === "paused");
  return (
    <div className="mx-auto max-w-[880px]">
      <PageHeader
        title="Win-back texts"
        crumb={<Link href="/customers" className="link">Customers</Link>}
        finding="One text to past customers who agreed to marketing texts, a few a day."
        actions={open || !list.length ? null : <Link href="/customers/win-back/new" className="btn-primary btn-sm">New campaign</Link>}
      />
      {list.length ? (
        <ul className="divide-y divide-rule overflow-hidden rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
          {list.map((c) => {
            const s = stats.get(c.id);
            return (
              <li key={c.id}>
                <Link href={`/customers/win-back/${c.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 transition-colors hover:bg-paper">
                  <span className="min-w-0 flex-1 basis-[240px]">
                    <span className="flex flex-wrap items-center gap-2"><span className="text-[15px] text-ink" style={{ fontWeight: 500 }}>{c.name}</span><StatusLabel status={c.status} /></span>
                    <span className="num block text-[13px] text-muted">{fmtDateTime(c.created_at, ctx.org.timezone)}</span>
                  </span>
                  <span className="num text-[14px] text-muted">{n(s?.sent ?? 0)} of {n(c.total)} sent · {n(s?.replied ?? 0)} replied · {n(s?.booked ?? 0)} booked{s?.value ? `, ${money(s.value)}` : ""}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState title="No campaigns yet" action={<Link href="/customers/win-back/new" className="btn-primary btn-sm">New campaign</Link>}>Remind past customers about a tune-up, and see who books.</EmptyState>
      )}
    </div>
  );
}
