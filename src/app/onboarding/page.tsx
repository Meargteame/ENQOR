import Link from "next/link";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { acceptInvitation, declineInvitation } from "@/app/invite-actions";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Mark, fmtPhone } from "@/components/ui";
import { ORG_COOKIE, myOrgs, requireUser } from "@/lib/auth";
import { pendingInvitations, type PendingInvitation } from "@/lib/invitations";
import { resolveSettings } from "@/lib/settings";
import { STEPS, companyInSetup, isStep, stepIndex, type StepKey } from "@/lib/setup";
import { adminDb } from "@/lib/supabase/admin";
import { describeTime, isBusinessOpen, nextOpenTime, renderTemplate } from "@/lib/workflows/rules";
import "./setup.css";
import { leaveSetup } from "./actions";
import { Glyph, tileOf } from "./_components/icons";
import { Art, DraftProvider, type Draft, type Scene } from "./_components/panel";
import { CompanyStep, HoursStep, PhonesStep, TeamStep, TryStep, YouStep } from "./_components/steps";

export const metadata: Metadata = { title: "Set up your company" };

const LEAD: Record<StepKey, [title: string, lead: string]> = {
  you: ["Let’s get you set up", "Six short steps and ENQOR is ready for your company. You can finish most of them later."],
  company: ["Tell us about your company", "Its name goes in every text ENQOR sends for you."],
  hours: ["When are you open?", "Callers hear back right away. After hours, ENQOR tells them when you’ll call."],
  phones: ["How do customers call you?", "ENQOR only steps in when nobody picks up."],
  team: ["Who else calls customers back?", "They see the same missed calls and messages, and who’s already on it."],
  try: ["This is what a missed caller gets", "Your company’s name, your hours. You can change the words any time in Settings."],
};

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ step?: string; new?: string; own?: string }> }) {
  const { step: asked, new: isNew, own } = await searchParams;
  const user = await requireUser();
  const [orgs, invitations] = await Promise.all([myOrgs(), pendingInvitations(user.email)]);
  // "new" starts another company, for someone who already has one.
  const mine = isNew ? undefined : companyInSetup(orgs, (await cookies()).get(ORG_COOKIE)?.value);
  if (!mine && orgs.length && !isNew) redirect("/leads");

  const org = mine?.organizations;
  const s = resolveSettings(org?.settings);
  const about = (user.user_metadata ?? {}) as { full_name?: string; phone?: string; job?: string };
  // The same template and the same words for "when" that a real missed call uses (runner.ts).
  const now = new Date();
  const zone = org?.timezone ?? "America/New_York";
  // From the next time they're closed, so it reads right while they're open too.
  let shut = now;
  for (let i = 0; i < 7 * 96 && isBusinessOpen(shut, zone, s.businessHours); i++) shut = new Date(shut.getTime() + 15 * 60_000);
  const reopens = nextOpenTime(shut, zone, s.businessHours);
  const when = reopens ? describeTime(reopens, now, zone) : "as soon as we can";
  const text = (w: string) => renderTemplate(s.templates.missed_call_sms, { company: "{company}", when: w });
  const draft: Draft = {
    name: mine?.full_name ?? about.full_name ?? "",
    job: about.job ?? "owner",
    company: org?.name ?? "",
    zone,
    hours: s.businessHours,
    office: org ? fmtPhone(org.office_phone) : "",
    mode: org?.office_phone ? s.calls.mode : "forwarded",
    invited: [],
    late: false,
    open: text("shortly"),
    closed: text(when),
  };

  // Invited, with no company of their own: ask which it is before asking anything else.
  if (!orgs.length && invitations.length && !own && !asked) {
    return (
      <Frame email={user.email} scene="invited" draft={{ ...draft, company: invitations[0].orgName }}>
        <Heading title="You’ve been invited" lead="Join the team that invited you, or start your own company on ENQOR." />
        <Invitations list={invitations} />
        <div className="mt-7 flex justify-center">
          <Link href="/onboarding?own=1" className="btn-secondary h-11 min-w-[200px] px-6 text-[15px]">Start my own company</Link>
        </div>
      </Frame>
    );
  }

  const furthest = org ? stepIndex(org.settings.setup!.step) : about.full_name ? 1 : 0;
  const step: StepKey = isStep(asked) && stepIndex(asked) <= furthest ? asked : STEPS[Math.min(furthest, STEPS.length - 1)].key;
  const at = stepIndex(step);
  const href = (k: StepKey) => `/onboarding?step=${k}${isNew ? "&new=1" : ""}`;
  const [title, lead] = LEAD[step];

  let form: React.ReactNode;
  if (step === "you") {
    form = <YouStep orgId={org?.id} isNew={Boolean(isNew)} name={draft.name} phone={fmtPhone(mine?.phone ?? about.phone ?? null)} job={draft.job} />;
  } else if (step === "company" || !org || !mine) {
    form = <CompanyStep orgId={org?.id} isNew={Boolean(isNew)} name={org?.name ?? ""} timezone={org?.timezone} profile={org?.settings.profile ?? {}} />;
  } else if (step === "hours") {
    form = <HoursStep orgId={org.id} hours={s.businessHours} onCall={mine.on_call} />;
  } else if (step === "phones") {
    form = <PhonesStep orgId={org.id} office={draft.office} mode={draft.mode} />;
  } else if (step === "team") {
    const { data } = await adminDb().from("invitations").select("email").eq("org_id", org.id).order("created_at");
    draft.invited = ((data ?? []) as Array<{ email: string }>).map((i) => i.email);
    form = <TeamStep orgId={org.id} invited={draft.invited} />;
  } else {
    form = <TryStep orgId={org.id} when={when} />;
  }

  const exit =
    org && step !== "try" ? (
      <form action={leaveSetup}>
        <input type="hidden" name="org" value={org.id} />
        <input type="hidden" name="later" value="1" />
        <button className="btn-secondary btn-sm">Save and exit</button>
      </form>
    ) : !org && orgs.length ? (
      <Link href="/leads" className="btn-secondary btn-sm">Cancel</Link>
    ) : null;

  return (
    <Frame email={user.email} scene={step} draft={draft} exit={exit}>
      {!org && invitations.length ? <div className="mb-8"><Invitations list={invitations} /></div> : null}
      <Progress at={at} furthest={furthest} href={href} />
      <Heading title={title} lead={lead} />
      {form}
    </Frame>
  );
}

function Heading({ title, lead }: { title: string; lead: string }) {
  return (
    <div className="mb-7">
      <h1 className="text-[28px] leading-[1.15] tracking-[-0.025em] text-balance sm:text-[32px]" style={{ fontWeight: 600 }}>{title}</h1>
      <p className="mt-2.5 max-w-[440px] text-[15px] leading-[1.5] text-muted">{lead}</p>
    </div>
  );
}

function Invitations({ list }: { list: PendingInvitation[] }) {
  return (
    <ul className="space-y-2">
      {list.map((inv) => (
        <li key={inv.id} className="flex flex-wrap items-center gap-3.5 rounded-[14px] border border-line bg-white px-4 py-3">
          <span className="min-w-[160px] flex-1">
            <span className="block text-[14px] leading-5" style={{ fontWeight: 600 }}>{inv.orgName}</span>
            <span className="block text-[13px] text-muted">Invited you to join as {inv.role === "admin" ? "an admin" : "staff"}</span>
          </span>
          <span className="flex items-center gap-2">
            <form action={declineInvitation.bind(null, inv.id)}>
              <SubmitButton className="btn-secondary btn-sm" pending="…">Decline</SubmitButton>
            </form>
            <form action={acceptInvitation.bind(null, inv.id)}>
              <SubmitButton className="btn-primary btn-sm" pending="Joining…">Join</SubmitButton>
            </form>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Where they are in the six steps, drawn like the lead page's Journey. Finished steps can be opened again. */
function Progress({ at, furthest, href }: { at: number; furthest: number; href: (k: StepKey) => string }) {
  return (
    <nav aria-label="Setup steps" className="relative mb-9 overflow-hidden rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
      <span className="halftone-corner" aria-hidden />
      <div className="relative flex items-center justify-between gap-3 px-5 pt-4 pb-1">
        <span className="h2">Setup</span>
        <Badge tone="neutral">Step {at + 1} of {STEPS.length}</Badge>
      </div>
      <ol className="relative grid grid-cols-6 px-2 pt-3 pb-4 sm:px-3">
        {STEPS.map((s, i) => {
          const now = i === at;
          const done = i < furthest && !now;
          const stop = (
            <>
              <span
                className={`grid h-8 w-8 place-items-center rounded-full ${
                  now ? `${tileOf(s.key)} shadow-[inset_0_0_0_1.5px_currentColor]` : done ? tileOf(s.key) : "bg-white text-faint shadow-[inset_0_0_0_1.5px_var(--color-control)]"
                }`}
              >
                <Glyph name={s.key} size={14} />
              </span>
              <span className={`mt-2 block text-[12px] leading-5 sm:text-[13px] ${now || done ? "text-ink" : "text-faint"}`} style={{ fontWeight: now || done ? 500 : 400 }}>{s.short}</span>
              <span className="block text-[12px] leading-4 text-faint">{now ? "Now" : done ? "Done" : "—"}</span>
            </>
          );
          const cls = "relative z-10 flex flex-col items-center text-center";
          return (
            <li key={s.key} aria-current={now ? "step" : undefined} className="relative min-w-0">
              {i < STEPS.length - 1 ? (
                <span aria-hidden className={`absolute top-[15px] left-1/2 h-[2px] w-full ${i < furthest ? "bg-ink/70" : "bg-[repeating-linear-gradient(90deg,var(--color-control)_0_4px,transparent_4px_8px)]"}`} />
              ) : null}
              {!now && i <= furthest ? (
                <Link href={href(s.key)} aria-label={done ? `${s.title}, done` : s.title} className={`${cls} rounded-[10px]`}>{stop}</Link>
              ) : (
                <span className={cls}>{stop}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Frame({ children, email, scene, draft, exit }: { children: React.ReactNode; email?: string | null; scene: Scene; draft: Draft; exit?: React.ReactNode }) {
  return (
    <DraftProvider saved={draft} scene={scene}>
      <div className="setup min-h-screen bg-ground text-ink p-3 lg:grid lg:grid-cols-[minmax(0,42fr)_minmax(0,58fr)]">
        {/* Hidden on a phone, except on the last step (see TryStep): there the card is the point. */}
        <Art scene={scene} email={email ?? ""} className="sticky top-3 hidden h-[calc(100vh-24px)] min-h-[620px] lg:flex" />
        <div className="mx-auto flex min-h-[calc(100vh-24px)] w-full max-w-[640px] flex-col px-3 sm:px-6">
          <header className="flex h-16 flex-none items-center justify-between gap-4 lg:h-[72px]">
            <Link href="/" aria-label="ENQOR home" className="flex items-center gap-2.5">
              <Mark />
              <span className="text-[15px] tracking-[0.18em]" style={{ fontWeight: 600 }}>ENQOR</span>
            </Link>
            {exit}
          </header>
          <main className={`flex-1 pt-5 pb-10 ${scene === "invited" ? "flex flex-col justify-center" : ""}`}>
            {children}
          </main>
          {/* Says which account this is, so nobody sets a company up under the wrong email. */}
          <form action="/auth/signout" method="post" className="flex flex-none flex-wrap justify-center gap-x-1.5 pb-5 text-center text-[13px] text-faint">
            <span className="max-w-full truncate">Signed in as {email}.</span>
            <button className="cursor-pointer text-ink underline decoration-control underline-offset-4">Sign out</button>
          </form>
        </div>
      </div>
    </DraftProvider>
  );
}
