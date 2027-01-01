"use server";
import { revalidatePath } from "next/cache";
import { logOpsAction, requireOperator } from "@/lib/ops";
import { resolveErrorGroup } from "@/lib/monitoring";
import { reencryptAll } from "@/lib/integrations/credentials";
import { hasEncryptionKey } from "@/lib/integrations/crypto";
import { aiReady } from "@/lib/ai/claude";
import { adminDb } from "@/lib/supabase/admin";
import { resolveSettings, type OrgSettings } from "@/lib/settings";
import { planOf } from "@/lib/offer";
import { planIdOf } from "@/lib/plan-gates";

export type OpsResult = { ok?: boolean; text?: string; at?: number };

/** Rewrites every stored secret under the current key (run after rotating INTEGRATIONS_ENCRYPTION_KEY). */
export async function reencryptAction(...args: [OpsResult, FormData]): Promise<OpsResult> {
  void args;
  const op = await requireOperator();
  if (!hasEncryptionKey()) return { ok: false, text: "INTEGRATIONS_ENCRYPTION_KEY isn't set on this server.", at: Date.now() };
  try {
    const r = await reencryptAll();
    const n = r.credentials + r.webhooks;
    const summary = n
      ? `Re-encrypted ${n} ${n === 1 ? "secret" : "secrets"} (${r.credentials} account, ${r.webhooks} webhook).`
      : "Every secret was already under the current key.";
    if (n) await logOpsAction(op, { action: "secrets.reencrypted", summary });
    revalidatePath("/ops/system");
    return { ok: true, text: summary, at: Date.now() };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      text: /key this server doesn't have|any configured key/.test(msg)
        ? "Some secrets use a key this server doesn't have. Set the old key as INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS, deploy, then try again."
        : `Stopped part way: ${msg}`,
      at: Date.now(),
    };
  }
}

export async function resolveErrorAction(fd: FormData) {
  const op = await requireOperator();
  const fp = String(fd.get("fingerprint") ?? "");
  if (!/^[0-9a-f]{32}$/.test(fp)) return;
  await resolveErrorGroup(fp);
  await logOpsAction(op, { action: "error.resolved", summary: `Marked an error group fixed.`, targetType: "error_group", targetId: fp });
  revalidatePath("/ops", "layout");
}

/**
 * AI call answering for one business. Only here, never in the business's own Settings: every call it
 * takes costs money. It can't be switched on until the server has its key, so nothing looks on that isn't.
 */
export async function saveAiAnsweringAction(...args: [OpsResult, FormData]): Promise<OpsResult> {
  const fd = args[1];
  const op = await requireOperator();
  const say = (ok: boolean, text: string): OpsResult => ({ ok, text, at: Date.now() });
  const orgId = String(fd.get("org") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(orgId)) return say(false, "That business couldn't be found.");
  const { data: org } = await adminDb().from("organizations").select("id, name, settings").eq("id", orgId).maybeSingle();
  if (!org) return say(false, "That business couldn't be found.");
  const before = resolveSettings(org.settings as Partial<OrgSettings>).aiAnswering;
  const enabled = fd.get("ai_on") === "on";
  if (enabled && !aiReady()) return say(false, "Set ANTHROPIC_API_KEY and AI_CALLS_LIVE=true on the server first. Nothing was changed.");
  const monthly = Number(String(fd.get("ai_monthly") ?? "").trim() || NaN);
  if (!Number.isInteger(monthly) || monthly < 1 || monthly > 1000) return say(false, "The monthly limit must be a whole number from 1 to 1000.");
  const facts = String(fd.get("ai_facts") ?? "").replace(/\s+/g, " ").trim();
  if (facts.length > 800) return say(false, "Keep the notes under 800 characters.");
  const { error } = await adminDb()
    .from("organizations")
    .update({ settings: { ...(org.settings as Partial<OrgSettings>), aiAnswering: { enabled, monthlyCalls: monthly, facts: facts || null } } })
    .eq("id", orgId);
  if (error) return say(false, `Couldn't save: ${error.message}`);
  const what = enabled === before.enabled ? "Changed AI call answering" : enabled ? "Turned AI call answering on" : "Turned AI call answering off";
  await logOpsAction(op, { action: "ai_answering.changed", summary: `${what} for ${org.name} (up to ${monthly} calls a month).`, targetType: "organization", targetId: orgId });
  revalidatePath(`/ops/${orgId}`);
  return say(true, enabled ? "Saved. The assistant answers this business's missed calls from now on." : "Saved. The assistant is off for this business.");
}

/** Sets the plan a business pays for. "none" takes the plan off, which switches every feature on. */
export async function savePlanAction(...args: [OpsResult, FormData]): Promise<OpsResult> {
  const fd = args[1];
  const op = await requireOperator();
  const say = (ok: boolean, text: string): OpsResult => ({ ok, text, at: Date.now() });
  const orgId = String(fd.get("org") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(orgId)) return say(false, "That business couldn't be found.");
  const { data: org } = await adminDb().from("organizations").select("id, name, settings").eq("id", orgId).maybeSingle();
  if (!org) return say(false, "That business couldn't be found.");
  const raw = String(fd.get("plan") ?? "");
  const plan = raw === "none" ? null : planOf(raw);
  if (plan === undefined) return say(false, "Pick a plan.");
  const before = planIdOf(org.settings as Partial<OrgSettings>);
  const { plan: _old, ...rest } = (org.settings ?? {}) as Partial<OrgSettings>;
  void _old;
  const { error } = await adminDb().from("organizations").update({ settings: plan ? { ...rest, plan: plan.id } : rest }).eq("id", orgId);
  if (error) return say(false, `Couldn't save: ${error.message}`);
  const name = (id: string | null) => planOf(id)?.name ?? "no plan";
  await logOpsAction(op, { action: "plan.changed", summary: `Changed ${org.name} from ${name(before)} to ${name(plan?.id ?? null)}.`, targetType: "organization", targetId: orgId });
  revalidatePath(`/ops/${orgId}`);
  return say(true, plan ? `Saved. ${org.name} is on ${plan.name} now.` : `Saved. ${org.name} has no plan, so every feature is on.`);
}
