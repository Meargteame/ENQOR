"use client";
import { startCallAction } from "@/app/(app)/actions";

/**
 * A tel: link that also notes "you called" on the lead, so the app can ask how it went.
 * The phone call itself happens on the device; logging never blocks it.
 */
export function CallButton({
  leadId,
  phone,
  className,
  children,
  "aria-label": ariaLabel,
}: {
  leadId: string;
  phone: string;
  className?: string;
  children: React.ReactNode;
  "aria-label"?: string;
}) {
  return (
    <a
      href={`tel:${phone}`}
      className={className}
      aria-label={ariaLabel}
      onClick={() => {
        startCallAction(leadId).catch(() => {});
      }}
    >
      {children}
    </a>
  );
}
