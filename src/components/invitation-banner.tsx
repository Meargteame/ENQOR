import { acceptInvitation, declineInvitation } from "@/app/invite-actions";
import { SubmitButton } from "@/components/submit-button";
import type { PendingInvitation } from "@/lib/invitations";

/** "Rivera Heating invited you to join as staff. [Join] [Decline]" for each waiting invitation (L-7). */
export function InvitationBanner({ invitations, tone = "light" }: { invitations: PendingInvitation[]; tone?: "light" | "dark" }) {
  if (!invitations.length) return null;
  const dark = tone === "dark";
  return (
    <div className={dark ? "mb-8 w-full space-y-2" : "border-b border-line bg-paper"}>
      {invitations.map((inv) => (
        <div
          key={inv.id}
          className={
            dark
              ? "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-white/15 px-4 py-3 text-sm text-white"
              : "flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm sm:px-6 lg:px-10"
          }
        >
          <span className={dark ? "" : "text-ink"} style={{ fontWeight: 500 }}>
            {inv.orgName} invited you to join as {inv.role === "admin" ? "an admin" : "staff"}.
          </span>
          <span className="ml-auto flex gap-2">
            <form action={acceptInvitation.bind(null, inv.id)}>
              <SubmitButton className="btn-primary btn-sm" pending="Joining…">Join</SubmitButton>
            </form>
            <form action={declineInvitation.bind(null, inv.id)}>
              <SubmitButton className="btn-secondary btn-sm" pending="…">Decline</SubmitButton>
            </form>
          </span>
        </div>
      ))}
    </div>
  );
}
