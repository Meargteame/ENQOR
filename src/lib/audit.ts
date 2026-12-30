import "server-only";
import { adminDb } from "@/lib/supabase/admin";

/**
 * R.1 — audit log. Records who changed what outside a lead's own history (settings, team, deletions).
 * Writing never throws: a failed audit write is logged to the server console, and the action that
 * caused it still succeeds.
 */
export type AuditActor = { id: string; label: string } | null;
export type Changes = Record<string, [unknown, unknown]>;

export type AuditAction = "settings.changed" | "team.invited" | "team.updated" | "team.removed" | "lead.deleted" | "customer.updated" | "customer.imported" | "winback.changed" | "plan.changed";

const MAX_CHANGES = 60;
const MAX_TEXT = 400;

export function actorOf(user: { id: string; email?: string | null }, membership?: { full_name?: string | null } | null): AuditActor {
  return { id: user.id, label: membership?.full_name?.trim() || user.email || "Someone" };
}

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const clip = (v: unknown): unknown => (typeof v === "string" && v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}…` : v);

/**
 * Field-by-field differences between two plain objects, as "a.b.c" → [before, after]. Nested objects
 * are walked; arrays and other values are compared whole. Long text is clipped.
 */
export function diff(before: unknown, after: unknown, path = "", out: Changes = {}): Changes {
  if (Object.keys(out).length >= MAX_CHANGES) return out;
  if (isPlain(before) && isPlain(after)) {
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      diff(before[k], after[k], path ? `${path}.${k}` : k, out);
    }
    return out;
  }
  if (JSON.stringify(before ?? null) !== JSON.stringify(after ?? null)) out[path || "value"] = [clip(before ?? null), clip(after ?? null)];
  return out;
}

export async function logAudit(e: {
  orgId: string;
  actor: AuditActor;
  action: AuditAction;
  summary: string;
  targetType?: string | null;
  targetId?: string | null;
  changes?: Changes;
}) {
  try {
    const { error } = await adminDb()
      .from("audit_log")
      .insert({
        org_id: e.orgId,
        actor_user_id: e.actor?.id ?? null,
        actor_label: e.actor?.label ?? null,
        action: e.action,
        target_type: e.targetType ?? null,
        target_id: e.targetId ?? null,
        summary: e.summary.slice(0, 300),
        changes: e.changes ?? {},
      });
    if (error) console.error("audit log write failed", error);
  } catch (err) {
    console.error("audit log write failed", err);
  }
}
