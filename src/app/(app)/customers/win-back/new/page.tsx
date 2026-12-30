import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/ui";
import { resolveSettings } from "@/lib/settings";
import { MONTHS } from "@/lib/winback-rules";
import { audience, notServedFor } from "@/lib/workflows/winback";
import { winbackPage } from "../guard";
import { Compose } from "./compose";

export const metadata = { title: "New win-back campaign" };

export default async function NewCampaignPage() {
  const { ctx, list, denied } = await winbackPage();
  if (denied) return denied;
  const { org } = ctx;
  const open = list.find((c) => c.status === "sending" || c.status === "paused");
  const shell = (body: React.ReactNode) => (
    <div className="mx-auto max-w-[880px]">
      <PageHeader title="New win-back campaign" crumb={<Link href="/customers/win-back" className="link">Win-back texts</Link>} />
      {body}
    </div>
  );
  if (open) return shell(<EmptyState title={`“${open.name}” is still open`} action={<Link href={`/customers/win-back/${open.id}`} className="btn-secondary btn-sm">See it</Link>}>Only one campaign runs at a time, so nobody gets two.</EmptyState>);
  if (!resolveSettings(org.settings).texting.live) return shell(<EmptyState title="Texting isn’t approved for your number yet" action={<Link href="/settings#calls" className="btn-secondary btn-sm">Open Settings</Link>}>Once Twilio approves it, switch texting on and come back.</EmptyState>);
  const who = await audience(org.id);
  if (!who.agreed) return shell(<EmptyState title="No customers have agreed to marketing texts yet" action={<Link href="/customers/import" className="btn-secondary btn-sm">Import customers</Link>}>Import a list with a column that shows who agreed, or record a yes on a customer’s page.</EmptyState>);
  return shell(
    <Compose
      company={org.name}
      agreed={who.agreed}
      leftOut={who.leftOut}
      counts={MONTHS.map((m) => notServedFor(who.people, m.months).length)}
      noDate={who.people.filter((p) => !p.last).length}
      sample={who.people[0]?.name ?? null}
    />,
  );
}
