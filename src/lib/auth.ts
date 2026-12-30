import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { userDb } from "@/lib/supabase/server";
import { adminDb } from "@/lib/supabase/admin";
import type { Lead, Membership, Organization } from "@/lib/types";
import { assertCan, canSeeLead, permsFor, type Permission } from "@/lib/permissions";
import { UserError } from "@/lib/errors";
import { whoIsSignedIn } from "@/lib/sign-in";
import { must } from "@/lib/supabase/must";

export const ORG_COOKIE = "enqor_org";

/** Checked once per page load, however many parts of the page ask. */
export const requireUser = cache(async () => {
  const db = await userDb();
  const { user, unsure } = await whoIsSignedIn(db.auth);
  if (unsure) throw new Error("ENQOR couldn't check your sign-in just now. You're still signed in: try again in a moment.");
  if (!user) redirect("/login");
  return user;
});

/** All organizations the signed-in user belongs to (an agency user may manage several clients). */
export const myOrgs = cache(async (): Promise<Array<Membership & { organizations: Organization }>> => {
  const user = await requireUser();
  // "Couldn't look" must not read as "belongs to no business", which would send them to set one up.
  const data = must(await adminDb().from("memberships").select("*, organizations(*)").eq("user_id", user.id).order("created_at"), "your businesses");
  return (data ?? []) as Array<Membership & { organizations: Organization }>;
});

/** Current user + selected organization. Redirects to onboarding if they have none. */
export async function requireMember(opts: { admin?: boolean; can?: Permission } = {}) {
  const user = await requireUser();
  const orgs = await myOrgs();
  if (!orgs.length) redirect("/onboarding");
  const selected = (await cookies()).get(ORG_COOKIE)?.value;
  const m = orgs.find((o) => o.org_id === selected) ?? orgs[0];
  if (opts.admin && m.role === "staff") throw new UserError("Only owners and admins can do this.");
  const perms = permsFor(m.role, m.organizations.settings);
  if (opts.can) assertCan(perms, opts.can);
  return { user, org: m.organizations, membership: m as Membership, orgs, perms };
}

/**
 * Loads a lead only if it belongs to the current organization and this member may see it
 * (staff limited to their own leads get "not found" for anyone else's).
 */
export async function requireLead(leadId: string, opts: { admin?: boolean; can?: Permission } = {}) {
  const ctx = await requireMember(opts);
  const { data } = await adminDb().from("leads").select("*").eq("id", leadId).eq("org_id", ctx.org.id).maybeSingle();
  if (!data || !canSeeLead(ctx.perms, ctx.user.id, data as Lead)) throw new UserError("Lead not found");
  return { ...ctx, lead: data as Lead };
}
