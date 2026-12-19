import "server-only";
import { adminDb } from "@/lib/supabase/admin";

export type PendingInvitation = { id: string; orgId: string; orgName: string; role: "admin" | "staff" };

/** Invitations waiting for this person's answer (FIX-LIST L-7). Empty if the table isn't there yet. */
export async function pendingInvitations(email: string | null | undefined): Promise<PendingInvitation[]> {
  const mine = (email ?? "").trim().toLowerCase();
  if (!mine) return [];
  const { data, error } = await adminDb().from("invitations").select("id, org_id, role").eq("email", mine).order("created_at");
  if (error || !data?.length) return [];
  const { data: orgs } = await adminDb().from("organizations").select("id, name").in("id", data.map((i) => i.org_id));
  const names = new Map((orgs ?? []).map((o) => [o.id as string, o.name as string]));
  return data.map((i) => ({ id: i.id, orgId: i.org_id, orgName: names.get(i.org_id) ?? "A business", role: i.role }));
}
