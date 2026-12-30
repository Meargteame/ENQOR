import type { Organization } from "@/lib/types";
import { fmtPhone } from "@/components/ui";
import type { OpenStatus } from "./hours";

/** Must match the opt-in wording registered with carriers (docs/a2p-registration.md). Stored with each lead that ticks the box. */
export const consentFor = (company: string) =>
  `I agree to receive text messages from ${company} about my request, including replies, appointment updates and follow-ups. Message frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out. Consent is not required to receive service. See our SMS Terms and Privacy Policy.`;

/** The dark band with the business's name, the page's question and a big call button; the form goes on the white sheet below. */
export function PublicPage({ org, title, status, phone, phoneNote = "No heat or cooling right now? Call instead.", action, children }: { org: Organization; title: string; status: OpenStatus | null; phone: string | null; phoneNote?: string; action?: React.ReactNode; children: React.ReactNode }) {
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
              {org.name.trim().charAt(0).toUpperCase() || "•"}
            </span>
            <span className="truncate text-[16px]" style={{ fontWeight: 500 }}>{org.name}</span>
          </div>
          <h1 className="mt-9 text-[38px] leading-[1.04] tracking-[-0.035em] sm:text-[52px]" style={{ fontWeight: 500 }}>{title}</h1>
          {status ? <div className="mt-4"><StatusChip status={status} /></div> : null}
          {phone || action ? (
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              {phone ? (
                <a href={`tel:${phone}`} className="btn-primary h-12 px-5 text-[16px]" aria-label={`Call ${org.name} on ${fmtPhone(phone)}`}>
                  <PhoneIcon />
                  <span className="num">{fmtPhone(phone)}</span>
                </a>
              ) : null}
              {action}
              {phone ? <span className="text-[14px] text-white/55">{phoneNote}</span> : null}
            </div>
          ) : null}
        </div>
      </header>
      <main className="relative -mt-8 rounded-t-[28px] bg-white px-4 pt-2 pb-16 sm:px-6">
        <div className="mx-auto max-w-[680px]">{children}</div>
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
