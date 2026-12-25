import type { Metadata } from "next";
import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { OFFER, usd } from "@/lib/offer";
import { resolveSettings } from "@/lib/settings";
import { localParts } from "@/lib/workflows/rules";
import { setupFacts } from "@/lib/onboarding/facts";
import { setupView } from "@/lib/onboarding/view";
import { SetupFormView } from "./_form";
import { SetupProgress } from "./_progress";

export const metadata: Metadata = { title: "Setup" };
export const maxDuration = 60; // the first steps of the phone setup run right after the form is sent

export default async function SetupPage() {
  const { org, membership, user } = await requireMember();
  const s = resolveSettings(org.settings);
  const { facts, setup } = await setupFacts(org);
  const view = setupView(facts);

  if (view.screen === "pay") {
    return (
      <>
        <PageHeader title="Setup" finding="Your setup form opens once the first month is paid." />
        <div className="panel max-w-[620px] px-5 py-6 sm:px-7">
          <p className="text-[16px] text-ink">
            The first month is {usd(OFFER.monthly)}. There&rsquo;s no setup fee, and it covers your number, your texts and the carrier registration.
          </p>
          {view.link ? (
            <a href={view.link} target="_blank" rel="noopener noreferrer" className="btn-primary mt-5 inline-flex h-11 px-6">Pay for the first month</a>
          ) : (
            <p className="mt-3 text-[15px] text-muted">Your invoice comes by email. Pay it the way it says there.</p>
          )}
          <p className="mt-4 text-[14px] text-muted">Already paid? We&rsquo;ll email you as soon as it reaches us, and the form opens here.</p>
        </div>
      </>
    );
  }
  if (view.screen === "form") {
    if (membership.role === "staff") {
      return (
        <>
          <PageHeader title="Setup" finding="An owner or admin of this business needs to fill in the setup form." />
          <Link href="/leads" className="btn-secondary">Go to Leads</Link>
        </>
      );
    }
    const before = setup?.form;
    return (
      <>
        <PageHeader title="Set up your missed-call texts" finding="One form, about 5 minutes. Have your IRS letter with your EIN next to you. We do the rest." />
        <SetupFormView
          correcting={view.correcting}
          quiet={s.quietHours}
          now={localParts(new Date(), org.timezone)}
          start={{
            legalName: before?.legalName ?? org.name,
            businessType: before?.businessType,
            website: before?.website,
            street: before?.street,
            city: before?.city,
            state: before?.state,
            zip: before?.zip,
            firstName: before?.firstName ?? membership.full_name?.split(/\s+/)[0],
            lastName: before?.lastName ?? (membership.full_name?.split(/\s+/).slice(1).join(" ") || undefined),
            position: before?.position,
            email: before?.email ?? user.email ?? undefined,
            mobile: before?.mobile ?? membership.phone ?? undefined,
            businessPhone: before?.businessPhone ?? org.office_phone ?? undefined,
            carrier: before?.carrier,
            timezone: before?.timezone ?? org.timezone,
            hours: before?.hours ?? s.businessHours,
          }}
        />
      </>
    );
  }
  return (
    <>
      <PageHeader title="Setup" finding={view.allDone ? "Everything is on. Missed callers get a text from your business within seconds." : "Here's where your setup stands. We'll email you when something changes."} />
      <SetupProgress view={view} />
    </>
  );
}
