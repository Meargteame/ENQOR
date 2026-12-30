"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { actorOf, logAudit } from "@/lib/audit";
import { requireMember } from "@/lib/auth";
import { runDueJobs } from "@/lib/workflows/runner";
import { formatUsPhone } from "@/lib/workflows/rules";
import { blockNumber, restoreCall, unblockNumber } from "@/lib/workflows/spam-calls";

const PAGE = "/settings/blocked";
type Ctx = Awaited<ReturnType<typeof requireMember>>;
const log = (ctx: Ctx, summary: string) =>
  logAudit({ orgId: ctx.org.id, actor: actorOf(ctx.user, ctx.membership), action: "settings.changed", targetType: "settings", targetId: "blocked", summary });

export async function blockNumberAction(f: FormData) {
  const ctx = await requireMember({ admin: true });
  const phone = await blockNumber(ctx.org, String(f.get("phone") ?? ""), ctx.user.id);
  await log(ctx, `Blocked ${formatUsPhone(phone)}`);
  revalidatePath(PAGE);
}

export async function unblockNumberAction(phone: string) {
  const ctx = await requireMember({ admin: true });
  if (await unblockNumber(ctx.org.id, phone)) await log(ctx, `Unblocked ${formatUsPhone(phone)}`);
  revalidatePath(PAGE);
}

/** "This was a customer": opens the lead it became. */
export async function restoreCallAction(callId: string) {
  const ctx = await requireMember({ admin: true });
  const lead = await restoreCall(ctx.org, callId);
  revalidatePath(PAGE);
  if (!lead) return;
  await log(ctx, `Made a stopped call from ${lead.phone ? formatUsPhone(lead.phone) : "a hidden number"} a lead`);
  after(() => runDueJobs().catch(console.error));
  redirect(`/leads/${lead.id}`);
}
