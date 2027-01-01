import Link from "next/link";
import { LockedPage } from "@/components/locked";
import { hasFeature } from "@/lib/plan-gates";
import { EmptyState, PageHeader, fmtPhone } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { adNumbers } from "@/lib/ad-sources";
import { env } from "@/lib/env";
import { freeNumbers, mayTypeNumber } from "@/lib/integrations/ad-numbers";
import { resolveSettings } from "@/lib/settings";
import { callbackPhone } from "@/lib/workflows/call-screening";
import { removeAdNumberAction, updateAdNumberAction } from "../actions";
import { requireIntegrationsAdmin } from "../_components/guard";
import { AddAdNumber } from "../_components/add-ad-number";
import { LinkBuilder } from "../_components/link-builder";

export const metadata = { title: "Ad tracking · Integrations · ENQOR" };

export default async function AdTrackingPage() {
  const { ctx, denied } = await requireIntegrationsAdmin();
  if (denied) return denied;
  const { org, user } = ctx;
  if (!hasFeature(org, "adTracking")) return <LockedPage title="Ad tracking" feature="adTracking" />;
  const [numbers, free] = await Promise.all([adNumbers(org.id), freeNumbers(org)]);
  const crumb = <Link href="/integrations" className="link">Integrations</Link>;
  if (!numbers) {
    return (
      <div className="mx-auto max-w-[760px]">
        <PageHeader title="Ad tracking" crumb={crumb} />
        <EmptyState title="Ad tracking isn’t switched on yet">Ask ENQOR support to switch it on.</EmptyState>
      </div>
    );
  }
  const { calls } = resolveSettings(org.settings);
  // A customer who rings an ad number hasn't reached anyone yet, so say who will be rung.
  const rings = calls.mode === "forwarded" ? (calls.callbackRing ? await callbackPhone(org) : null) : org.office_phone;

  return (
    <div className="mx-auto max-w-[760px] space-y-6">
      <PageHeader
        title="Ad tracking"
        crumb={crumb}
        finding="Give each ad its own phone number or link, and Reports shows which ones bring booked jobs."
        actions={<Link href="/reports#ads" className="btn-secondary btn-sm">See results</Link>}
      />

      <section className="panel" aria-labelledby="num-h">
        <div className="border-b border-line px-5 py-4">
          <h2 id="num-h" className="h2">Phone numbers</h2>
          <p className="mt-1 text-[14px] text-muted">
            {rings ? <>Calls to an ad number ring <span className="num text-ink">{fmtPhone(rings)}</span>. Missed ones are texted back, like any other call.</> : "Nobody is set to be rung for these numbers, so every call counts as missed and gets a text back."}
            {calls.mode === "forwarded" || !rings ? <> <Link href="/settings#calls" className="link">Change who is rung</Link></> : null}
          </p>
        </div>
        {numbers.length ? (
          <ul className="divide-y divide-rule">
            {numbers.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                <span className="min-w-0 flex-1 basis-[200px]">
                  <span className="block truncate text-[15px] text-ink" style={{ fontWeight: 500 }}>{n.name}</span>
                  <span className="block text-[13px] text-muted">
                    <span className="num">{fmtPhone(n.phone)}</span>
                    {n.monthly_cost != null ? <> · <span className="num">${Number(n.monthly_cost).toLocaleString("en-US")}</span> a month</> : null}
                  </span>
                </span>
                {/* The key closes the form once the change is saved. */}
                <details key={`${n.name}:${n.monthly_cost}`} className="group w-full sm:w-auto [&[open]]:w-full [&[open]]:order-last">
                  <summary className="btn-secondary btn-sm w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden">Edit</summary>
                  <form action={updateAdNumberAction.bind(null, n.id)} className="mt-3 grid gap-3 rounded-[12px] bg-paper p-4 sm:grid-cols-[1fr_160px_auto] sm:items-end">
                    <div>
                      <label htmlFor={`n-${n.id}`} className="label">Ad</label>
                      <input id={`n-${n.id}`} name="name" required maxLength={60} defaultValue={n.name} className="input" />
                    </div>
                    <div>
                      <label htmlFor={`c-${n.id}`} className="label">Cost a month</label>
                      <input id={`c-${n.id}`} name="cost" inputMode="decimal" defaultValue={n.monthly_cost ?? ""} placeholder="$500" className="input num" />
                    </div>
                    <SubmitButton pending="Saving…">Save</SubmitButton>
                  </form>
                </details>
                <form action={removeAdNumberAction.bind(null, n.id)}>
                  <SubmitButton className="btn-secondary btn-sm" pending="Removing…" confirm={`Remove ${fmtPhone(n.phone)}? Calls and texts to it stop reaching ENQOR, so take it off the ad first. Its past results stay in Reports.`}>
                    Remove
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-5 text-[15px] text-muted">No ad numbers yet. Add one for each ad you pay for: Google, a yard sign, a postcard.</p>
        )}
        <div className="rounded-b-[inherit] border-t border-line bg-paper px-5 py-5">
          <AddAdNumber connected={free.connected} free={free.numbers.map(({ sid, phone }) => ({ sid, phone }))} error={free.error} mayType={mayTypeNumber(user.email)} />
        </div>
      </section>

      <section className="panel" aria-labelledby="link-h">
        <div className="border-b border-line px-5 py-4">
          <h2 id="link-h" className="h2">Links for online ads</h2>
          <p className="mt-1 text-[14px] text-muted">Point an ad or a QR code at this link. It opens your enquiry form, and each lead shows the ad it came from.</p>
        </div>
        <div className="px-5 py-5">
          <LinkBuilder base={`${env.baseUrl()}/f/${org.public_key}`} />
          <p className="mt-4 text-[13px] leading-5 text-faint">
            Sending ads to your own website instead? The ENQOR button on it picks up the same tags (utm_source, utm_campaign), and clicks from Google Ads are recognised without any.
          </p>
        </div>
      </section>
    </div>
  );
}
