import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { fmtPhone } from "@/components/ui";
import { captchaSiteKey } from "@/lib/http/captcha";
import { resolveSettings } from "@/lib/settings";
import { findOpenSlots } from "@/lib/workflows/booking";
import { slotDays } from "@/lib/workflows/booking-rules";
import { loadOrgByKey } from "@/lib/workflows/engine";
import { onlineBookingLive } from "@/lib/workflows/online-booking";
import { PublicPage, consentFor } from "../chrome";
import { openStatus } from "../hours";
import { BookingForm } from "./booking-form";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const org = await loadOrgByKey((await params).key);
  return { title: org ? { absolute: `Book a visit · ${org.name}` } : "Not found" };
}

export default async function BookPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { key } = await params;
  const query = await searchParams;
  const org = await loadOrgByKey(key);
  if (!org) notFound();
  const embed = query.embed === "1";
  // Which ad they came from travels along to the other form.
  const kept = new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (typeof v === "string" ? [[k, v.slice(0, 200)]] : []))).toString();
  const enquire = `/f/${org.public_key}${kept ? `?${kept}` : ""}`;
  if (!onlineBookingLive(org)) redirect(enquire);
  const settings = resolveSettings(org.settings);
  const phone = org.office_phone ?? org.sms_number;
  const status = openStatus(new Date(), org.timezone, settings.businessHours);
  const form = (
    <BookingForm
      publicKey={org.public_key}
      orgName={org.name}
      phone={phone ? fmtPhone(phone) : null}
      days={slotDays(await findOpenSlots(org), org.timezone)}
      feeNote={settings.booking.feeNote}
      consentText={consentFor(org.name)}
      captchaSiteKey={captchaSiteKey()}
      enquireHref={enquire}
      embed={embed}
    />
  );
  if (embed) {
    return (
      <div className="min-h-screen bg-white px-4 pt-5 pb-6">
        <h1 className="pr-10 text-[20px] leading-tight tracking-[-0.02em] text-ink" style={{ fontWeight: 500 }}>Book a visit</h1>
        <p className="mt-1 text-[14px] text-muted">{org.name}</p>
        {form}
      </div>
    );
  }
  return <PublicPage org={org} title="Book a visit" status={status} phone={phone}>{form}</PublicPage>;
}
