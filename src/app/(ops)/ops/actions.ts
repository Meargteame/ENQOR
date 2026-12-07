"use server";
import { revalidatePath } from "next/cache";
import { logOpsAction, requireOperator } from "@/lib/ops";
import { resolveErrorGroup } from "@/lib/monitoring";
import { reencryptAll } from "@/lib/integrations/credentials";
import { hasEncryptionKey } from "@/lib/integrations/crypto";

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
