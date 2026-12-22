import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadOrgByKey } from "@/lib/workflows/engine";
import { resolveSettings } from "@/lib/settings";
import { fmtPhone } from "@/components/ui";
import { EnquiryForm } from "./form";
import { openStatus, type OpenStatus } from "./hours";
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
const CONSENT_LINKS = "See our SMS Terms and Privacy Policy.";

export default async function HostedForm({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ embed?: string }> }) {
  const { key } = await params;
  // Inside the website button (public/widget.js): no big header, and a form short enough for a small panel.
  const embed = (await searchParams).embed === "1";
  const org = await loadOrgByKey(key);
  if (!org) notFound();
  // Must match the opt-in wording registered with carriers (docs/a2p-registration.md section 3,
  // FIX-LIST A-3). This exact text is stored with each lead that ticks the box.
  const consentText = `I agree to receive text messages from ${org.name} about my request, including replies, appointment updates and follow-ups. Message frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out. Consent is not required to receive service. ${CONSENT_LINKS}`;
  const phone = org.office_phone ?? org.sms_number;
  const status = openStatus(new Date(), org.timezone, resolveSettings(org.settings).businessHours);
  const initial = org.name.trim().charAt(0).toUpperCase() || "•";

  if (embed) {
    return (
      <div className="min-h-screen bg-white px-4 pt-5 pb-6">
        <h1 className="pr-10 text-[20px] leading-tight tracking-[-0.02em] text-ink" style={{ fontWeight: 500 }}>How can we help?</h1>
        <p className="mt-1 text-[14px] leading-5 text-muted">
          {org.name}{status ? ` · ${status.label}` : ""}
          {phone ? <>. No heat or cooling? Call <a href={`tel:${phone}`} target="_top" className="num whitespace-nowrap text-ink underline underline-offset-2">{fmtPhone(phone)}</a></> : null}
        </p>
        <EnquiryForm compact publicKey={org.public_key} consentText={consentText} phone={phone ? fmtPhone(phone) : null} orgName={org.name} status={status} captchaSiteKey={captchaSiteKey()} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ink">
      <header className="relative overflow-hidden px-4 pt-6 pb-16 text-white sm:px-6 sm:pt-8 sm:pb-20">
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: "radial-gradient(circle, rgb(255 255 255 / 0.1) 1.1px, transparent 1.6px)",
            backgroundSize: "8px 8px",
            WebkitMaskImage: "radial-gradient(90% 120% at 100% 0%, #000 0%, transparent 60%)",
            maskImage: "radial-gradient(90% 120% at 100% 0%, #000 0%, transparent 60%)",
          }}
        />
        <div className="relative mx-auto max-w-[680px]">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px] bg-white text-[16px] text-ink" style={{ fontWeight: 600 }} aria-hidden>
              {initial}
            </span>
            <span className="truncate text-[16px]" style={{ fontWeight: 500 }}>{org.name}</span>
          </div>
          <h1 className="mt-9 text-[38px] leading-[1.04] tracking-[-0.035em] sm:text-[52px]" style={{ fontWeight: 500 }}>How can we help?</h1>
          {status ? <div className="mt-4"><StatusChip status={status} /></div> : null}
          {phone ? (
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
              <a href={`tel:${phone}`} className="btn-primary h-12 px-5 text-[16px]" aria-label={`Call ${org.name} on ${fmtPhone(phone)}`}>
                <PhoneIcon />
                <span className="num">{fmtPhone(phone)}</span>
              </a>
              <span className="text-[14px] text-white/55">No heat or cooling right now? Call instead.</span>
            </div>
          ) : null}
        </div>
      </header>
      <main className="relative -mt-8 rounded-t-[28px] bg-white px-4 pt-2 pb-16 sm:px-6">
        <div className="mx-auto max-w-[680px]">
          <EnquiryForm publicKey={org.public_key} consentText={consentText} phone={phone ? fmtPhone(phone) : null} orgName={org.name} status={status} captchaSiteKey={captchaSiteKey()} />
        </div>
      </main>
    </div>
  );
}

function StatusChip({ status }: { status: OpenStatus }) {
  return (
    <span className="inline-flex h-7 items-center gap-2 rounded-full bg-white/10 px-3 text-[13px] text-white/80" style={{ fontWeight: 500 }}>
      <span className={`h-1.5 w-1.5 rounded-full ${status.open ? "bg-lime" : "bg-wait"}`} aria-hidden />
      {status.label}
    </span>
  );
}

function PhoneIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M5.2 1.5H2.8c-.7 0-1.3.6-1.2 1.3.6 6.1 5.4 10.9 11.5 11.5.7.1 1.3-.5 1.3-1.2v-2.4l-3-1.2-1.6 1.6A9 9 0 0 1 4.9 6.2l1.6-1.6-1.3-3.1Z"
        stroke="#fff"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
