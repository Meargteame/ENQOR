import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadOrgByKey } from "@/lib/workflows/engine";
import { resolveSettings } from "@/lib/settings";
import { fmtPhone } from "@/components/ui";
import { EnquiryForm } from "./form";
import { PublicPage, consentFor } from "./chrome";
import { openStatus } from "./hours";
import { onlineBookingLive } from "@/lib/workflows/online-booking";
import { captchaSiteKey } from "@/lib/http/captcha";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const org = await loadOrgByKey((await params).key);
  return { title: org ? { absolute: `Request service · ${org.name}` } : "Not found" };
}

/**
 * D.8 hosted enquiry form (owner chose the "band" layout): the business in a dark band with its
 * open/closed line and a big call button, the form on a white sheet below. Phone first: most people
 * arrive from a text or a search on their phone.
 */
export default async function HostedForm({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { key } = await params;
  // Inside the website button (public/widget.js): no big header, and a form short enough for a small panel.
  const query = await searchParams;
  const embed = query.embed === "1";
  const org = await loadOrgByKey(key);
  if (!org) notFound();
  const consentText = consentFor(org.name);
  const phone = org.office_phone ?? org.sms_number;
  const status = openStatus(new Date(), org.timezone, resolveSettings(org.settings).businessHours);
  // The ad tags on the link go along, so a booking counts for the ad too.
  const kept = new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (typeof v === "string" ? [[k, v.slice(0, 200)]] : []))).toString();
  const book = onlineBookingLive(org) ? `/f/${org.public_key}/book${kept ? `?${kept}` : ""}` : null;

  if (embed) {
    return (
      <div className="min-h-screen bg-white px-4 pt-5 pb-6">
        <h1 className="pr-10 text-[20px] leading-tight tracking-[-0.02em] text-ink" style={{ fontWeight: 500 }}>How can we help?</h1>
        <p className="mt-1 text-[14px] leading-5 text-muted">
          {org.name}{status ? ` · ${status.label}` : ""}
          {phone ? <>. No heat or cooling? Call <a href={`tel:${phone}`} target="_top" className="num whitespace-nowrap text-ink underline underline-offset-2">{fmtPhone(phone)}</a></> : null}
        </p>
        {book ? <a href={book} className="btn-secondary mt-4 h-11 w-full text-[15px]">Pick a visit time</a> : null}
        <EnquiryForm compact publicKey={org.public_key} consentText={consentText} phone={phone ? fmtPhone(phone) : null} orgName={org.name} status={status} captchaSiteKey={captchaSiteKey()} />
      </div>
    );
  }

  return (
    <PublicPage org={org} title="How can we help?" status={status} phone={phone} action={book ? <a href={book} className="inline-flex h-12 items-center justify-center rounded-full bg-white px-5 text-[16px] text-ink hover:bg-white/90" style={{ fontWeight: 500 }}>Pick a visit time</a> : null}>
      <EnquiryForm publicKey={org.public_key} consentText={consentText} phone={phone ? fmtPhone(phone) : null} orgName={org.name} status={status} captchaSiteKey={captchaSiteKey()} />
    </PublicPage>
  );
}
