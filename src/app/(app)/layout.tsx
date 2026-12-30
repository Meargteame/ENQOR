import { requireMember } from "@/lib/auth";
import { leadScope } from "@/lib/permissions";
import { isSimulated } from "@/lib/env";
import { adminDb } from "@/lib/supabase/admin";
import { dateToZonedInput, zonedInputToDate } from "@/lib/workflows/rules";
import { switchOrg, toggleEmergencyStop } from "./actions";
import { AppShell } from "@/components/app-shell";
import { SubmitButton } from "@/components/submit-button";
import { InvitationBanner } from "@/components/invitation-banner";
import { pendingInvitations } from "@/lib/invitations";
import { inboxWaiting } from "@/lib/inbox";
import { resolveSettings } from "@/lib/settings";
import Link from "next/link";
import { setupFacts } from "@/lib/onboarding/facts";
import { setupView } from "@/lib/onboarding/view";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { org, orgs, membership, user, perms } = await requireMember();
  const db = adminDb();
  const scope = leadScope(perms, user.id);
  const waitingQuery = () => {
    const q = db
      .from("leads")
      .select("id, created_at", { count: "exact" })
      .eq("org_id", org.id)
      .eq("status", "new")
      .is("handed_off_at", null)
      .is("first_human_contact_at", null);
    return scope ? q.or(scope) : q;
  };
  // Follow-ups due by the end of today (business time zone) for me or nobody in particular.
  const endOfToday = (() => {
    const local = dateToZonedInput(new Date(), org.timezone).slice(0, 10);
    return zonedInputToDate(`${local}T23:59`, org.timezone)!.toISOString();
  })();
  const startOfToday = (() => {
    const local = dateToZonedInput(new Date(), org.timezone).slice(0, 10);
    return zonedInputToDate(`${local}T00:00`, org.timezone)!.toISOString();
  })();
  const [{ count: openAlerts }, { count: waiting, data: oldest }, { count: tasksDue }, { count: visitsToday }, invitations, inbox] = await Promise.all([
    db.from("alerts").select("id", { count: "exact", head: true }).eq("org_id", org.id).is("resolved_at", null),
    waitingQuery().order("created_at", { ascending: true }).limit(1),
    db
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("org_id", org.id)
      .is("done_at", null)
      .lte("due_at", endOfToday)
      .or(`assigned_to.eq.${user.id},assigned_to.is.null`),
    db
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("org_id", org.id)
      .eq("status", "scheduled")
      .eq("technician_id", user.id)
      .gte("starts_at", startOfToday)
      .lte("starts_at", endOfToday),
    pendingInvitations(user.email),
    inboxWaiting(org.id, perms, user.id),
  ]);

  // A paid client who isn't live yet gets their next setup step on every page, and a link in the menu.
  const live = Boolean(org.sms_number) && resolveSettings(org.settings).texting.live;
  const setup = !live && membership.role !== "staff" ? await setupFacts(org).then((r) => (r.facts.paid ? setupView(r.facts) : null)).catch(() => null) : null;
  const setupLine =
    setup?.screen === "form"
      ? { text: setup.correcting ? "Please check your business details." : "Next: fill in your setup form.", more: setup.correcting ? "Carriers couldn’t match some of them." : "About 5 minutes, then we do the rest.", button: "Open the form" }
      : setup?.screen === "progress" && setup.showForwarding
        ? { text: "Your number is ready.", more: "Turn on forwarding on your business phone. It takes about a minute.", button: "Show me how" }
        : null;

  const banners = (
    <>
      <InvitationBanner invitations={invitations} />
      {org.automation_paused ? (
        <div className="border-b border-negative/30 bg-negative-bg">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm sm:px-6 lg:px-10">
            <span className="h-2 w-2 flex-none rounded-full bg-negative" aria-hidden />
            <span className="text-ink" style={{ fontWeight: 500 }}>Emergency stop is on.</span>
            <span className="text-muted">No automatic customer messages are going out. Staff alerts still work.</span>
            {membership.role !== "staff" ? (
              <form action={toggleEmergencyStop} className="ml-auto">
                <SubmitButton className="btn-primary btn-sm" pending="Resuming…">Resume automation</SubmitButton>
              </form>
            ) : null}
          </div>
        </div>
      ) : null}
      {setupLine ? (
        <div className="border-b border-line bg-mint">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm sm:px-6 lg:px-10">
            <span className="text-ink" style={{ fontWeight: 500 }}>{setupLine.text}</span>
            <span className="text-muted">{setupLine.more}</span>
            <Link href="/setup" className="btn-primary btn-sm ml-auto">{setupLine.button}</Link>
          </div>
        </div>
      ) : null}
      {org.sms_number && !resolveSettings(org.settings).texting.live && !setupLine ? (
        <div className="border-b border-warning/30 bg-warning-bg">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm sm:px-6 lg:px-10">
            <span className="h-2 w-2 flex-none rounded-full bg-warning" aria-hidden />
            <span className="text-ink" style={{ fontWeight: 500 }}>Texting is waiting for carrier approval (A2P).</span>
            <span className="text-muted">Missed calls and voicemails are still caught and your team is alerted by email. Callers get texts once it&rsquo;s approved.</span>
            {setup?.screen === "progress" ? (
              <Link href="/setup" className="btn-secondary btn-sm ml-auto">See your setup</Link>
            ) : membership.role !== "staff" ? (
              <Link href="/settings#calls" className="btn-secondary btn-sm ml-auto">It&rsquo;s approved: turn texting on</Link>
            ) : null}
          </div>
        </div>
      ) : null}
      {isSimulated() ? (
        <div className="border-b border-line bg-paper">
          <div className="flex items-center gap-2 px-4 py-2 text-[13px] text-muted sm:px-6 lg:px-10">
            <span className="h-1.5 w-1.5 flex-none rounded-full bg-wait" aria-hidden />
            <span className="text-ink" style={{ fontWeight: 500 }}>Demo mode</span>
            <span>Texts and emails are logged on each lead, not sent.</span>
          </div>
        </div>
      ) : null}
    </>
  );

  return (
    <AppShell
      banners={banners}
      orgs={orgs.map((o) => ({ id: o.org_id, name: o.organizations.name }))}
      currentOrgId={org.id}
      email={user.email ?? ""}
      role={membership.role}
      showReports={perms.reports}
      showSetup={Boolean(setup)}
      inbox={inbox}
      waiting={waiting ?? 0}
      oldestWaitingAt={oldest?.[0]?.created_at ?? null}
      oldestWaitingId={oldest?.[0]?.id ?? null}
      alerts={openAlerts ?? 0}
      tasksDue={tasksDue ?? 0}
      visitsToday={visitsToday ?? 0}
      switchOrg={switchOrg}
    >
      {children}
    </AppShell>
  );
}
