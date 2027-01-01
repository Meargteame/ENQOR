import "server-only";
import { teamLimitOf } from "@/lib/plan-gates";
import { actorOf, logAudit } from "@/lib/audit";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { withinRateLimit } from "@/lib/http/rate-limit";
import { sendEmail } from "@/lib/integrations/email";
import { isOperator } from "@/lib/ops";
import { adminDb } from "@/lib/supabase/admin";
import type { Membership, Organization } from "@/lib/types";
import { normalizeEmail } from "@/lib/workflows/rules";

/**
 * The account for an email, if one exists. Uses the auth_user_id_by_email lookup (L-7); before that
 * migration runs, falls back to listing accounts, which only sees the first 1,000.
 */
async function existingUserId(email: string): Promise<string | undefined> {
  const admin = adminDb();
  const { data, error } = await admin.rpc("auth_user_id_by_email", { p_email: email });
  if (!error) return (data as string | null) ?? undefined;
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  return list?.users.find((u) => u.email?.toLowerCase() === email)?.id;
}

const INVITES_PER_DAY = { business: 20, person: 30, address: 3 };

/**
 * Anyone can sign up, and every invitation is an email from ENQOR's own domain, so a flood of them could
 * get all of ENQOR's email marked as spam. Limited per business, per person (one person can create many
 * businesses) and per address. The people running ENQOR set up clients, so only the last one binds them.
 */
async function limitInvitations(orgId: string, by: { id: string; email?: string | null }, to: string) {
  const day = 86_400;
  if (!isOperator(by.email)) {
    const ok =
      (await withinRateLimit(`invite:org:${orgId}`, INVITES_PER_DAY.business, day)) && (await withinRateLimit(`invite:by:${by.id}`, INVITES_PER_DAY.person, day));
    if (!ok) throw new UserError("That's a lot of invitations for one day. Try again tomorrow, or contact us if you need to add a bigger team now.");
  }
  if (!(await withinRateLimit(`invite:to:${to}`, INVITES_PER_DAY.address, day))) {
    throw new UserError(`${to} has already been sent several invitations today. Ask them to check their spam folder, or try again tomorrow.`);
  }
}

/**
 * Starter allows a few people: members plus open invitations, not counting `email` (a re-sent invitation).
 * Throws in words the owner can act on when the team is full.
 */
export async function assertTeamRoom(org: Organization, email: string | null, countInvites = true) {
  const limit = teamLimitOf(org);
  if (limit === null) return;
  const db = adminDb();
  const [{ count: members }, invites] = await Promise.all([
    db.from("memberships").select("user_id", { count: "exact", head: true }).eq("org_id", org.id),
    countInvites ? db.from("invitations").select("email").eq("org_id", org.id) : Promise.resolve({ data: [] as Array<{ email: string }> }),
  ]);
  const open = (invites.data ?? []).filter((i) => i.email !== email).length;
  if ((members ?? 0) + open >= limit) throw new UserError(`Your plan has room for ${limit} people, and your team is full. Remove someone, or ask us to move you to Growth for your whole team.`);
}

type By = { org: Organization; user: { id: string; email?: string | null }; membership: Pick<Membership, "full_name"> };

/** Invites someone to the business by email. The caller has checked that `by` is an owner or admin. */
export async function inviteTeammate(by: By, to: { email: string; role: "admin" | "staff"; fullName?: string | null }): Promise<{ email: string; emailFailed: boolean }> {
  const { org, user: me, membership } = by;
  const { role } = to;
  const fullName = to.fullName ?? null;
  const email = to.email.trim().toLowerCase();
  const admin = adminDb();
  if (!normalizeEmail(email)) throw new UserError(`"${to.email}" doesn't look like an email address.`);
  await assertTeamRoom(org, email);
  // Reuse an existing account (e.g. agency staff on several clients) or create one.
  //
  // We don't use Supabase's own invite email: its link can't complete the secure sign-in flow
  // /auth/callback uses, so invitees landed on "That sign-in link didn't work" (FIX-LIST G-3).
  // Instead the account is created here and we send our own email pointing at /login, where the
  // normal sign-in link works. This also keeps working when public sign-up is switched off.
  const existing = await existingUserId(email);
  if (existing) {
    // Re-inviting someone already on the team would overwrite their role (and could demote the
    // owner, S-7), so it's refused; roles change in the team list.
    const { data: already } = await admin.from("memberships").select("user_id").eq("org_id", org.id).eq("user_id", existing).maybeSingle();
    if (already) throw new UserError(`${email} is already on the team. To change their role, use the team list in Settings.`);
  }
  await limitInvitations(org.id, me, email);
  let memberId = existing;
  if (!memberId) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error || !data.user) throw new Error(error?.message ?? "Couldn't create the account");
    memberId = data.user.id;
  }
  // Everyone is asked first: they join, or start their own company instead, when they sign in
  // (FIX-LIST L-7). Adding a new address straight to the team left its owner in a company they
  // hadn't chosen, with no sign of how to make their own.
  const { error: notAsked } = await admin
    .from("invitations")
    .upsert({ org_id: org.id, email, role, full_name: fullName, invited_by: me.id }, { onConflict: "org_id,email" });
  if (notAsked) {
    // Before the invitations migration runs, fall back to adding them directly.
    console.warn("invitations table unavailable, adding member directly:", notAsked.message);
    await admin
      .from("memberships")
      .upsert({ org_id: org.id, user_id: memberId, role, email, full_name: fullName }, { onConflict: "org_id,user_id" });
  }
  let emailFailed = false;
  const inviter = membership.full_name || me.email || "Your team";
  // A new account has no password yet, so the page opens on the emailed link.
  const signIn = `${env.baseUrl()}/login?${existing ? "" : "mode=link&"}email=${encodeURIComponent(email)}`;
  await sendEmail({
    to: email,
    subject: `${inviter} invited you to join ${org.name} on ENQOR`,
    text: [
      `Hi${fullName ? ` ${fullName.split(/\s+/)[0]}` : ""},`,
      "",
      `${inviter} invited you to join ${org.name} on ENQOR, where the team sees new enquiries and missed calls and who's calling them back.`,
      "",
      existing ? "Sign in to accept or decline:" : 'Open this page and ask for a sign-in link, then accept or decline. You can set a password later with "Forgot password?":',
      signIn,
      "",
      "If you weren't expecting this, you can ignore this email.",
    ].join("\n"),
  }).catch((e) => {
    console.error("invite email failed", e);
    emailFailed = true;
  });
  await logAudit({
    orgId: org.id,
    actor: actorOf(me, membership),
    action: "team.invited",
    targetType: "member",
    targetId: memberId,
    summary: `Invited ${email} as ${role === "admin" ? "an admin" : "staff"}`,
    changes: { role: [null, role] },
  });
  return { email, emailFailed };
}
