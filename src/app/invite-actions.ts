"use server";
import type { Organization } from "@/lib/types";
import { assertTeamRoom } from "@/lib/team-invites";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ORG_COOKIE, requireUser } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";

/** The signed-in person's own invitation, or null (someone else's id gets nothing). */
async function myInvitation(invitationId: string) {
  const user = await requireUser();
  const email = (user.email ?? "").toLowerCase();
  const { data } = await adminDb().from("invitations").select("*").eq("id", invitationId).eq("email", email).maybeSingle();
  return { user, email, inv: data as { id: string; org_id: string; role: "admin" | "staff"; full_name: string | null } | null };
}

export async function acceptInvitation(invitationId: string) {
  const { user, email, inv } = await myInvitation(invitationId);
  if (!inv) return redirect("/leads");
  const db = adminDb();
  const { data: already } = await db.from("memberships").select("user_id").eq("org_id", inv.org_id).eq("user_id", user.id).maybeSingle();
  if (!already) {
    const { data: org } = await db.from("organizations").select("*").eq("id", inv.org_id).maybeSingle();
    if (org) await assertTeamRoom(org as Organization, email, false);
    const { error } = await db.from("memberships").insert({ org_id: inv.org_id, user_id: user.id, role: inv.role, email, full_name: inv.full_name });
    if (error) throw new Error(`Couldn't join: ${error.message}`);
    await logAudit({
      orgId: inv.org_id,
      actor: { id: user.id, label: inv.full_name || email },
      action: "team.updated",
      targetType: "member",
      targetId: user.id,
      summary: `${email} accepted the invitation and joined as ${inv.role === "admin" ? "an admin" : "staff"}`,
    });
  }
  await db.from("invitations").delete().eq("id", inv.id);
  (await cookies()).set(ORG_COOKIE, inv.org_id, { httpOnly: true, sameSite: "lax", path: "/" });
  redirect("/leads");
}

export async function declineInvitation(invitationId: string) {
  const { email, inv } = await myInvitation(invitationId);
  if (inv) {
    await adminDb().from("invitations").delete().eq("id", inv.id);
    await logAudit({
      orgId: inv.org_id,
      actor: null,
      action: "team.removed",
      targetType: "member",
      targetId: null,
      summary: `${email} declined the invitation`,
    });
  }
  revalidatePath("/", "layout");
}
