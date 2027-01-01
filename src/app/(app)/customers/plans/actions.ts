"use server";
import { assertFeature } from "@/lib/plan-gates";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { actorOf, diff, logAudit } from "@/lib/audit";
import { requireMember } from "@/lib/auth";
import { UserError } from "@/lib/errors";
import { LEAD_DAYS } from "@/lib/plan-rules";
import { resolveSettings } from "@/lib/settings";
import { adminDb } from "@/lib/supabase/admin";
import { bookPlanVisit, endPlan, renewPlan, savePlan } from "@/lib/workflows/plans";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
type Ctx = Awaited<ReturnType<typeof requireMember>>;
const log = (ctx: Ctx, customerId: string, summary: string) =>
  logAudit({ orgId: ctx.org.id, actor: actorOf(ctx.user, ctx.membership), action: "plan.changed", targetType: "customer", targetId: customerId, summary });
const refresh = (customerId: string) => {
  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers/plans");
};

export async function savePlanAction(customerId: string, f: FormData) {
  const ctx = await requireMember({ can: "editCustomers" });
  const price = str(f, "price").replace(/[$,\s]/g, "");
  if (price && !/^\d+(\.\d{1,2})?$/.test(price)) throw new UserError("Enter the price as a number, like 189.");
  const { plan, added } = await savePlan(ctx.org, customerId, { id: ctx.user.id, name: ctx.membership.full_name || ctx.user.email || "a teammate" }, {
    name: str(f, "plan"),
    price: price ? Number(price) : null,
    billed: str(f, "billed"),
    visits: Number(str(f, "visits")),
    started: str(f, "started"),
    next: str(f, "next"),
    renews: str(f, "renews") || null,
    consent: str(f, "texts_how") || null,
  });
  await log(ctx, customerId, `${added ? "Added" : "Changed"} the maintenance plan "${plan.name}"`);
  refresh(customerId);
}

export async function endPlanAction(planId: string) {
  const ctx = await requireMember({ can: "editCustomers" });
  const plan = await endPlan(ctx.org.id, planId);
  if (!plan) return;
  await log(ctx, plan.customer_id, `Ended the maintenance plan "${plan.name}"`);
  refresh(plan.customer_id);
}

export async function renewPlanAction(planId: string, from: string) {
  const ctx = await requireMember({ can: "editCustomers" });
  const plan = await renewPlan(ctx.org, planId, from);
  if (!plan) return;
  await log(ctx, plan.customer_id, `Renewed the maintenance plan "${plan.name}" to ${plan.renews_on}`);
  refresh(plan.customer_id);
}

export async function bookPlanVisitAction(planId: string) {
  const ctx = await requireMember({ can: "editCustomers" });
  const lead = await bookPlanVisit(ctx.org, planId, { id: ctx.user.id });
  redirect(`/leads/${lead.id}#visits-h`);
}

export async function saveReminders(f: FormData) {
  const ctx = await requireMember({ admin: true });
  assertFeature(ctx.org, "maintenancePlans");
  const before = resolveSettings(ctx.org.settings).plans;
  const days = Number(str(f, "lead_days"));
  const value = { remind: f.get("remind") === "on", leadDays: (LEAD_DAYS as readonly number[]).includes(days) ? days : before.leadDays };
  const { error } = await adminDb().from("organizations").update({ settings: { ...ctx.org.settings, plans: value } }).eq("id", ctx.org.id);
  if (error) throw new Error(`Couldn't save: ${error.message}`);
  const changes = diff({ plans: before }, { plans: value });
  if (Object.keys(changes).length) {
    await logAudit({ orgId: ctx.org.id, actor: actorOf(ctx.user, ctx.membership), action: "settings.changed", targetType: "settings", targetId: "plans", summary: value.remind ? `Turned tune-up reminders on, ${value.leadDays} days before` : "Turned tune-up reminders off", changes });
  }
  revalidatePath("/customers/plans");
}
