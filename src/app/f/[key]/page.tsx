import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadOrgByKey } from "@/lib/workflows/engine";
import { fmtPhone } from "@/components/ui";
import { EnquiryForm } from "./form";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const org = await loadOrgByKey((await params).key);
  return { title: org ? { absolute: `Request service · ${org.name}` } : "Not found" };
}

export default async function HostedForm({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const org = await loadOrgByKey(key);
  if (!org) notFound();
  const consentText = `I agree to receive text messages from ${org.name} about my request, including appointment updates and follow-ups. Up to 5 messages per request. Msg & data rates may apply. Reply STOP to opt out. Consent is not required to receive service.`;
  const phone = org.office_phone ?? org.sms_number;
  const initial = org.name.trim().charAt(0).toUpperCase() || "•";
  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-[680px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-[8px] bg-ink text-[15px] text-white" style={{ fontWeight: 600 }} aria-hidden>
              {initial}
            </span>
            <span className="truncate text-[16px] text-ink" style={{ fontWeight: 500 }}>{org.name}</span>
          </div>
          {phone ? (
            <a
              href={`tel:${phone}`}
              className="num inline-flex h-10 flex-none items-center gap-2 rounded-[8px] border border-control px-3 text-[14px] text-ink hover:border-ink"
              style={{ fontWeight: 500 }}
              aria-label={`Call ${org.name} on ${fmtPhone(phone)}`}
            >
              <PhoneIcon />
              <span className="hidden sm:inline">{fmtPhone(phone)}</span>
              <span className="sm:hidden">Call</span>
            </a>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-[680px] px-4 pt-10 pb-20 sm:px-6 sm:pt-16">
        <h1 className="text-[38px] leading-[1.04] tracking-[-0.035em] text-ink sm:text-[52px]" style={{ fontWeight: 500 }}>
          How can we help?
        </h1>
        <p className="mt-4 text-[17px] leading-[1.55] text-muted sm:text-[18px]">
          Tell us what&apos;s going on and {org.name} will get right back to you.
        </p>

        {phone ? (
          <div className="mt-7 flex flex-col gap-3 rounded-lg border border-[#f0d2ad] bg-warning-bg p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-start gap-3">
              <span className="mt-[7px] h-2 w-2 flex-none rounded-full bg-wait" aria-hidden />
              <p className="text-[15px] leading-6 text-ink">
                <span style={{ fontWeight: 500 }}>No heat or cooling right now?</span>{" "}
                <span className="text-muted">Call <span className="num text-ink">{fmtPhone(phone)}</span> instead of filling this in.</span>
              </p>
            </div>
            <a href={`tel:${phone}`} className="btn-primary h-11 flex-none px-4 text-[15px]">
              <PhoneIcon light /> Call now
            </a>
          </div>
        ) : null}

        <EnquiryForm publicKey={org.public_key} consentText={consentText} phone={phone ? fmtPhone(phone) : null} />
      </main>
    </div>
  );
}

function PhoneIcon({ light = false }: { light?: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M5.2 1.5H2.8c-.7 0-1.3.6-1.2 1.3.6 6.1 5.4 10.9 11.5 11.5.7.1 1.3-.5 1.3-1.2v-2.4l-3-1.2-1.6 1.6A9 9 0 0 1 4.9 6.2l1.6-1.6-1.3-3.1Z"
        stroke={light ? "#fff" : "#000"}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
