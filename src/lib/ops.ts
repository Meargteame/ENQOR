/**
 * R.4 Operator console (Session B): a view across every business, for whoever runs ENQOR.
 *
 * Access: signed-in users whose email is listed in OPS_ADMIN_EMAILS (comma separated). Everyone
 * else gets a plain 404, so the console's existence isn't advertised. Reads use the service role
 * after that check. Customer contact details never reach the console: it shows counts, and any
 * error text is passed through `redactContact` first.
 */
import { planIdOf } from "@/lib/plan-gates";
import type { PlanId } from "@/lib/offer";
import "server-only";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { resolveSettings, type AiAnsweringSettings, type OrgSettings } from "@/lib/settings";

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------
export function operatorEmails(): string[] {
  return (process.env.OPS_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isOperator(email: string | null | undefined): boolean {
  if (!email) return false;
  return operatorEmails().includes(email.trim().toLowerCase());
}

export type Operator = { id: string; email: string };

/** Signed out → /login. Signed in but not an operator → 404. */
export async function requireOperator(): Promise<Operator> {
  const user = await requireUser();
  if (!isOperator(user.email)) notFound();
  return { id: user.id, email: user.email!.toLowerCase() };
}

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------
/** Masks email addresses and phone-like numbers in free text (provider errors can quote them). */
export function redactContact(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    // Phone-like: 9+ digits with the usual separators. Dates ("2026-12-06", 8 digits) stay readable.
    .replace(/\+?\d[\d\s().-]{6,}\d/g, (m) => (m.replace(/\D/g, "").length >= 9 && !/\d{4}-\d{2}-\d{2}/.test(m) ? "[phone]" : m));
}

// ---------------------------------------------------------------------------
// Businesses
// ---------------------------------------------------------------------------
export type BusinessRow = {
  org_id: string;
  name: string;
  created_at: string;
  automation_paused: boolean;
  members: number;
  leads_30d: number;
  last_lead_at: string | null;
  last_sign_in_at: string | null;
  open_alerts: number;
  failed_jobs_7d: number;
};

export type BusinessState = "attention" | "paused" | "active" | "quiet" | "new";

const DAY = 86_400_000;

export function lastActive(b: Pick<BusinessRow, "last_lead_at" | "last_sign_in_at">): string | null {
  const t = [b.last_lead_at, b.last_sign_in_at].filter(Boolean) as string[];
  return t.length ? t.sort().at(-1)! : null;
}

/** One word for the list: something is failing, the emergency stop is on, in use, gone quiet, or just signed up. */
export function businessState(b: BusinessRow, now = new Date()): BusinessState {
  if (b.failed_jobs_7d > 0 || b.open_alerts > 0) return "attention";
  if (b.automation_paused) return "paused";
  const last = lastActive(b);
  if (last && now.getTime() - Date.parse(last) < 14 * DAY) return "active";
  if (now.getTime() - Date.parse(b.created_at) < 14 * DAY) return "new";
  return "quiet";
}

const STATE_ORDER: Record<BusinessState, number> = { attention: 0, paused: 1, active: 2, new: 3, quiet: 4 };

export function sortBusinesses(rows: BusinessRow[], now = new Date()): BusinessRow[] {
  return [...rows].sort(
    (a, b) =>
      STATE_ORDER[businessState(a, now)] - STATE_ORDER[businessState(b, now)] ||
      (lastActive(b) ?? "").localeCompare(lastActive(a) ?? "") ||
      a.name.localeCompare(b.name),
  );
}

export async function listBusinesses(q = ""): Promise<{ rows: BusinessRow[]; total: number }> {
  const { data, error } = await adminDb().rpc("ops_business_stats");
  if (error) throw new Error(error.message);
  const all = (data ?? []) as BusinessRow[];
  const needle = q.trim().toLowerCase();
  const rows = needle ? all.filter((b) => b.name.toLowerCase().includes(needle)) : all;
  return { rows: sortBusinesses(rows), total: all.length };
}

export type BusinessDetail = {
  org: { id: string; name: string; created_at: string; timezone: string; automation_paused: boolean; has_number: boolean };
  aiAnswering: AiAnsweringSettings & { calls30: number };
  /** The paid plan, or null when none is set (every feature on). */
  plan: PlanId | null;
  team: Array<{ name: string | null; email: string | null; role: string; joined: string }>;
  leads: { last30: number; booked30: number; total: number };
  alerts: Array<{ kind: string; count: number }>;
  failedJobs: Array<{ kind: string; count: number; last_error: string; last_at: string }>;
  integrations: {
    credentials: Array<{ provider: string; status: string; last_error: string }>;
    endpoints: number;
    endpointsOn: number;
    failedDeliveries24h: number;
    apiKeys: number;
  };
  errors: Array<{ fingerprint: string; kind: string; message: string; route: string | null; count: number; last_seen: string }>;
};

type Row = Record<string, unknown>;

function groupBy<T extends Row>(rows: T[], key: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
  return m;
}

export async function businessDetail(orgId: string, now = new Date()): Promise<BusinessDetail | null> {
  const db = adminDb();
  const { data: org } = await db
    .from("organizations")
    .select("id, name, created_at, timezone, automation_paused, sms_number, settings")
    .eq("id", orgId)
    .maybeSingle();
  if (!org) return null;
  const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();

  const [team, leads30, booked30, leadsAll, alerts, jobs, creds, endpoints, deliveries, keys, errors, aiCalls] = await Promise.all([
    db.from("memberships").select("full_name, email, role, created_at").eq("org_id", orgId).order("created_at"),
    db.from("leads").select("id", { count: "exact", head: true }).eq("org_id", orgId).gte("created_at", ago(30)),
    db.from("leads").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("status", "booked").gte("created_at", ago(30)),
    db.from("leads").select("id", { count: "exact", head: true }).eq("org_id", orgId),
    db.from("alerts").select("kind").eq("org_id", orgId).is("resolved_at", null).limit(500),
    db.from("jobs").select("kind, last_error, updated_at").eq("org_id", orgId).eq("status", "failed").gte("updated_at", ago(7)).order("updated_at", { ascending: false }).limit(200),
    db.from("integration_credentials").select("provider, status, last_error").eq("org_id", orgId),
    db.from("webhook_endpoints").select("enabled").eq("org_id", orgId),
    db.from("webhook_deliveries").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("status", "failed").gte("updated_at", ago(1)),
    db.from("api_keys").select("id", { count: "exact", head: true }).eq("org_id", orgId).is("revoked_at", null),
    db.from("error_groups").select("fingerprint, kind, message, route, count, last_seen").eq("last_org_id", orgId).is("resolved_at", null).order("last_seen", { ascending: false }).limit(20),
    db.from("lead_events").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("type", "ai_call").gte("created_at", ago(30)),
  ]);

  const alertGroups = groupBy((alerts.data ?? []) as Row[], (r) => String(r.kind));
  const jobGroups = groupBy((jobs.data ?? []) as Row[], (r) => String(r.kind));
  const eps = (endpoints.data ?? []) as Array<{ enabled: boolean }>;
  const o = org as Row;

  return {
    org: {
      id: String(o.id),
      name: String(o.name),
      created_at: String(o.created_at),
      timezone: String(o.timezone),
      automation_paused: Boolean(o.automation_paused),
      has_number: Boolean(o.sms_number),
    },
    aiAnswering: { ...resolveSettings(o.settings as Partial<OrgSettings>).aiAnswering, calls30: aiCalls.count ?? 0 },
    plan: planIdOf(o.settings as Partial<OrgSettings>),
    team: ((team.data ?? []) as Row[]).map((m) => ({
      name: (m.full_name as string) ?? null,
      email: (m.email as string) ?? null,
      role: String(m.role),
      joined: String(m.created_at),
    })),
    leads: { last30: leads30.count ?? 0, booked30: booked30.count ?? 0, total: leadsAll.count ?? 0 },
    alerts: [...alertGroups].map(([kind, rs]) => ({ kind, count: rs.length })).sort((a, b) => b.count - a.count),
    failedJobs: [...jobGroups]
      .map(([kind, rs]) => ({ kind, count: rs.length, last_error: redactContact(String(rs[0].last_error ?? "")), last_at: String(rs[0].updated_at) }))
      .sort((a, b) => b.count - a.count),
    integrations: {
      credentials: ((creds.data ?? []) as Row[]).map((c) => ({
        provider: String(c.provider),
        status: String(c.status),
        last_error: redactContact(c.last_error as string | null),
      })),
      endpoints: eps.length,
      endpointsOn: eps.filter((e) => e.enabled).length,
      failedDeliveries24h: deliveries.count ?? 0,
      apiKeys: keys.count ?? 0,
    },
    errors: ((errors.data ?? []) as Row[]).map((e) => ({
      fingerprint: String(e.fingerprint),
      kind: String(e.kind),
      message: redactContact(String(e.message)),
      route: (e.route as string) ?? null,
      count: Number(e.count),
      last_seen: String(e.last_seen),
    })),
  };
}

// ---------------------------------------------------------------------------
// System
// ---------------------------------------------------------------------------
export async function webhookQueue(now = new Date()) {
  const db = adminDb();
  const dayAgo = new Date(now.getTime() - DAY).toISOString();
  const [pending, failed, ok] = await Promise.all([
    db.from("webhook_deliveries").select("id", { count: "exact", head: true }).in("status", ["pending", "sending"]),
    db.from("webhook_deliveries").select("id", { count: "exact", head: true }).eq("status", "failed").gte("updated_at", dayAgo),
    db.from("webhook_deliveries").select("id", { count: "exact", head: true }).eq("status", "succeeded").gte("updated_at", dayAgo),
  ]);
  return { pending: pending.count ?? 0, failed24h: failed.count ?? 0, succeeded24h: ok.count ?? 0 };
}

// ---------------------------------------------------------------------------
// Log of operator actions
// ---------------------------------------------------------------------------
export type OpsAction = "secrets.reencrypted" | "error.resolved" | "ai_answering.changed" | "plan.changed";

export type OpsLogEntry = {
  id: number;
  actor_email: string;
  action: OpsAction;
  target_type: string | null;
  target_id: string | null;
  summary: string;
  created_at: string;
};

/** Never throws: a failed log write is reported on the server console and the action still counts. */
export async function logOpsAction(op: Operator, e: { action: OpsAction; summary: string; targetType?: string; targetId?: string }) {
  try {
    const { error } = await adminDb()
      .from("ops_actions")
      .insert({
        actor_user_id: op.id,
        actor_email: op.email,
        action: e.action,
        target_type: e.targetType ?? null,
        target_id: e.targetId ?? null,
        summary: e.summary.slice(0, 300),
      });
    if (error) console.error("[enqor:ops] could not log action:", error.message);
  } catch (err) {
    console.error("[enqor:ops] could not log action:", err);
  }
}

export async function recentOpsActions(limit = 10): Promise<OpsLogEntry[]> {
  const { data } = await adminDb().from("ops_actions").select("*").order("created_at", { ascending: false }).limit(limit);
  return (data ?? []) as OpsLogEntry[];
}
