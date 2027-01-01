"use server";
import { assertFeature } from "@/lib/plan-gates";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { actorOf, logAudit } from "@/lib/audit";
import { requireMember } from "@/lib/auth";
import { UserError } from "@/lib/errors";
import { setCampaign, startCampaign } from "@/lib/workflows/winback";

export async function startCampaignAction(input: { name: string; body: string; months: number; perDay: number; registered: boolean }): Promise<{ error: string }> {
  const { org, user, membership } = await requireMember({ admin: true });
  const actor = actorOf(user, membership);
  let id: string;
  try {
    const r = await startCampaign(org, { id: user.id, name: actor?.label ?? "Someone" }, { name: String(input.name), body: String(input.body), months: Number(input.months), perDay: Number(input.perDay), registered: input.registered === true });
    id = r.id;
    await logAudit({ orgId: org.id, actor, action: "winback.changed", targetType: "winback", targetId: id, summary: `Started win-back texts to ${r.total} ${r.total === 1 ? "customer" : "customers"}` });
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    console.error("win-back", e);
    return { error: "Something went wrong on our side. Nothing was sent." };
  }
  revalidatePath("/customers/win-back", "layout");
  redirect(`/customers/win-back/${id}`);
}

const DID = { sending: "Resumed", paused: "Paused", stopped: "Stopped" } as const;
export async function setCampaignAction(id: string, to: keyof typeof DID): Promise<void> {
  if (!Object.hasOwn(DID, to)) throw new UserError("Unknown choice.");
  const { org, user, membership } = await requireMember({ admin: true });
  if (to === "sending") assertFeature(org, "winback");
  const c = await setCampaign(org.id, id, to);
  if (c) await logAudit({ orgId: org.id, actor: actorOf(user, membership), action: "winback.changed", targetType: "winback", targetId: id, summary: `${DID[to]} the win-back texts "${c.name}"` });
  revalidatePath("/customers/win-back", "layout");
}
