import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, myOrgs } from "@/lib/auth";
import { userDb } from "@/lib/supabase/server";
import { Mark } from "@/components/ui";
import { SetupRail } from "./_components/business-setup";
import { ZONES } from "./zones";
import { InvitationBanner } from "@/components/invitation-banner";
import { pendingInvitations } from "@/lib/invitations";

async function createOrg(formData: FormData) {
  "use server";
  await requireUser();
  const db = await userDb();
  const tz = String(formData.get("timezone") ?? "");
  const { error } = await db.rpc("create_organization", {
    p_name: String(formData.get("name") ?? "").trim().slice(0, 80) || "My HVAC company",
    p_timezone: ZONES.some(([z]) => z === tz) ? tz : "America/New_York",
  });
  if (error) throw new Error(error.message);
  redirect("/settings");
}

function FrameWide({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-ink px-5 sm:px-10 lg:px-14">
      <header className="flex h-16 items-center sm:h-20">
        <Link href="/" aria-label="ENQOR home" className="flex items-center gap-2.5 text-white">
          <Mark />
          <span className="text-[15px] tracking-[0.18em]" style={{ fontWeight: 600 }}>ENQOR</span>
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-[1120px] flex-1 items-center py-10">{children}</main>
    </div>
  );
}

/** D.7: name the business and pick its time zone, with the rest of setup shown as a checklist. */
export default async function Onboarding() {
  const user = await requireUser();
  if ((await myOrgs()).length) redirect("/leads");
  const invitations = await pendingInvitations(user.email);
  return (
    <FrameWide>
      {invitations.length ? (
        <div className="w-full">
          <InvitationBanner invitations={invitations} tone="dark" />
          <SetupRail action={createOrg} />
        </div>
      ) : (
        <SetupRail action={createOrg} />
      )}
    </FrameWide>
  );
}
