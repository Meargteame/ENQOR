/**
 * R.5 Error monitoring, built in (no outside service needed).
 *
 * - `captureError` records unexpected errors in `error_groups`, grouped by a fingerprint of kind + message
 *   (ids and numbers stripped) + route, and tells whoever runs ENQOR when a group is new, comes back after
 *   being resolved, or reaches 10 / 100 / 1000 occurrences. Alerts go to OPS_ALERT_EMAIL and/or
 *   OPS_ALERT_WEBHOOK (anything that accepts Slack-style `{ "text": … }` JSON). It never throws.
 * - `UserError`s ("Pick a day…", permission messages) and Next's redirect / not-found signals are ignored.
 * - `heartbeat` and `healthReport` back `/api/health` for an uptime monitor.
 * - `listErrorGroups` / `resolveErrorGroup` are for the operator console (R.4).
 */
import "server-only";
import { createHash } from "node:crypto";
import { adminDb } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/integrations/email";
import { isUserError } from "@/lib/errors";
import { baseUrlProblem, emailConfigProblem, isProduction, smsConfigProblem } from "@/lib/env";

export type ErrorKind = "server" | "client" | "job" | "cron";

export interface ErrorContext {
  kind: ErrorKind;
  /** Page path, API route, "action:/leads/[id]" or "job:customer_message". */
  route?: string | null;
  digest?: string | null;
  orgId?: string | null;
}

export interface ErrorGroup {
  fingerprint: string;
  kind: ErrorKind;
  message: string;
  route: string | null;
  stack: string | null;
  last_digest: string | null;
  last_org_id: string | null;
  count: number;
  first_seen: string;
  last_seen: string;
  resolved_at: string | null;
  notified_at: string | null;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Same bug, same text: ids, long hex and numbers don't split a group. */
export function normalizeMessage(message: string) {
  return message
    .replace(UUID, "<id>")
    .replace(/\b[0-9a-f]{16,}\b/gi, "<hex>")
    .replace(/\d+/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

/** /leads/2f0c…?tab=x → /leads/[id] */
export function normalizeRoute(route: string | null | undefined) {
  if (!route) return "";
  return route
    .split("?")[0]
    .replace(UUID, "[id]")
    .replace(/\/\d+(?=\/|$)/g, "/[n]")
    .slice(0, 200);
}

export function fingerprint(kind: ErrorKind, message: string, route?: string | null) {
  return createHash("sha256").update(`${kind}|${normalizeMessage(message)}|${normalizeRoute(route)}`).digest("hex").slice(0, 32);
}

/** Next.js uses thrown errors for redirect() and notFound(); they aren't failures. */
const NEXT_SIGNAL = /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE)/;

export function isIgnorable(err: unknown) {
  if (isUserError(err)) return true;
  const digest = typeof err === "object" && err !== null ? String((err as { digest?: unknown }).digest ?? "") : "";
  const message = err instanceof Error ? err.message : String(err);
  return NEXT_SIGNAL.test(digest) || NEXT_SIGNAL.test(message);
}

const MILESTONES = [10, 100, 1000, 10_000];
const MIN_GAP_MS = 15 * 60_000;

/** New, back after being resolved, or a milestone count (at most one alert per group per 15 minutes). */
export function shouldAlert(r: { is_new: boolean; reopened: boolean; total: number; notified_at: string | null }, now: Date) {
  if (r.is_new || r.reopened) return true;
  if (!MILESTONES.includes(r.total)) return false;
  return !r.notified_at || now.getTime() - new Date(r.notified_at).getTime() >= MIN_GAP_MS;
}

// A burst of different errors shouldn't bury the inbox: at most 20 alerts per hour per server.
const MAX_ALERTS_PER_HOUR = 20;
let alertWindow = { start: 0, sent: 0 };
export function allowAlert(now: Date) {
  if (now.getTime() - alertWindow.start >= 3_600_000) alertWindow = { start: now.getTime(), sent: 0 };
  if (alertWindow.sent >= MAX_ALERTS_PER_HOUR) return false;
  alertWindow.sent++;
  return true;
}
export const _resetAlertWindow = () => (alertWindow = { start: 0, sent: 0 });

function describe(err: unknown) {
  if (err instanceof Error) return { message: `${err.name && err.name !== "Error" ? `${err.name}: ` : ""}${err.message || "(no message)"}`, stack: err.stack ?? null };
  if (typeof err === "string") return { message: err, stack: null };
  try {
    return { message: JSON.stringify(err).slice(0, 500), stack: null };
  } catch {
    return { message: String(err), stack: null };
  }
}

/** Records an unexpected error and alerts when it matters. Safe to call anywhere; never throws. */
export async function captureError(err: unknown, ctx: ErrorContext): Promise<void> {
  try {
    if (isIgnorable(err)) return;
    const { message, stack } = describe(err);
    console.error(`[enqor:${ctx.kind}]${ctx.route ? ` ${ctx.route}` : ""} ${message}`);
    const fp = fingerprint(ctx.kind, message, ctx.route);
    const { data, error } = await adminDb().rpc("record_error", {
      p_fingerprint: fp,
      p_kind: ctx.kind,
      p_message: message.slice(0, 1000),
      p_route: ctx.route ? normalizeRoute(ctx.route) : null,
      p_stack: stack ? stack.split("\n").slice(0, 25).join("\n") : null,
      p_digest: ctx.digest ?? null,
      p_org: ctx.orgId ?? null,
    });
    if (error) {
      console.error("[enqor:monitoring] could not record error:", error.message);
      return;
    }
    const row = (Array.isArray(data) ? data[0] : data) as { is_new: boolean; reopened: boolean; total: number; notified_at: string | null } | undefined;
    const now = new Date();
    if (!row || !shouldAlert(row, now) || !hasAlertTarget() || !allowAlert(now)) return;
    await sendOpsAlert({ fp, message, stack, ctx, row });
    await adminDb().from("error_groups").update({ notified_at: now.toISOString() }).eq("fingerprint", fp);
  } catch (e) {
    console.error("[enqor:monitoring] capture failed:", e instanceof Error ? e.message : e);
  }
}

const hasAlertTarget = () => Boolean(process.env.OPS_ALERT_EMAIL || process.env.OPS_ALERT_WEBHOOK);

async function sendOpsAlert(a: {
  fp: string;
  message: string;
  stack: string | null;
  ctx: ErrorContext;
  row: { is_new: boolean; reopened: boolean; total: number };
}) {
  const what = a.row.is_new ? "New error" : a.row.reopened ? "Error is back" : `Error seen ${a.row.total} times`;
  const subject = `[ENQOR] ${what}: ${a.message.slice(0, 90)}`;
  const lines = [
    `${what} (${a.ctx.kind})`,
    "",
    a.message,
    "",
    `Where: ${a.ctx.route ? normalizeRoute(a.ctx.route) : "unknown"}`,
    `Count: ${a.row.total}`,
    a.ctx.digest ? `Reference: ${a.ctx.digest}` : null,
    a.ctx.orgId ? `Business: ${a.ctx.orgId}` : null,
    `Group: ${a.fp}`,
    a.stack ? `\n${a.stack.split("\n").slice(0, 12).join("\n")}` : null,
  ].filter((l) => l !== null);
  const text = lines.join("\n");
  const jobs: Promise<unknown>[] = [];
  if (process.env.OPS_ALERT_EMAIL) jobs.push(sendEmail({ to: process.env.OPS_ALERT_EMAIL, subject, text }));
  if (process.env.OPS_ALERT_WEBHOOK) {
    jobs.push(
      fetch(process.env.OPS_ALERT_WEBHOOK, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: `*${subject}*\n${text.split("\n").slice(2, 9).join("\n")}` }),
        signal: AbortSignal.timeout(5000),
      }),
    );
  }
  const results = await Promise.allSettled(jobs);
  for (const r of results) if (r.status === "rejected") console.error("[enqor:monitoring] alert failed:", String(r.reason));
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
let lastBeat = 0;

/** The job runner calls this each pass (written at most every 30 s). */
export async function heartbeat(key: "runner", value: Record<string, unknown> = {}) {
  const now = Date.now();
  if (now - lastBeat < 30_000) return;
  lastBeat = now;
  try {
    await adminDb().from("system_status").upsert({ key, value, updated_at: new Date(now).toISOString() }, { onConflict: "key" });
  } catch {
    /* health is best effort */
  }
}
export const _resetHeartbeat = () => (lastBeat = 0);

export type HealthStatus = "ok" | "degraded" | "down";
export interface Check {
  ok: boolean;
  detail: string;
}

/** Thresholds: the runner should run at least every 5 minutes; due jobs shouldn't wait more than 10. */
export const RUNNER_STALE_MIN = 5;
export const OVERDUE_MIN = 10;

export function summarize(checks: Record<string, Check>): HealthStatus {
  if (!checks.database?.ok) return "down";
  return Object.values(checks).every((c) => c.ok) ? "ok" : "degraded";
}

/**
 * Production settings that would make ENQOR quietly do nothing (texting in demo mode). When wrong it
 * records an error, which alerts OPS_ALERT_EMAIL / OPS_ALERT_WEBHOOK (first time, then at 10, 100…
 * occurrences, and again if it comes back after being marked fixed). Never throws.
 */
export async function configCheck(): Promise<Check> {
  const problem = smsConfigProblem() ?? baseUrlProblem();
  if (!problem) return { ok: true, detail: isProduction() ? "Live texting (Twilio)" : "Demo mode (not production)" };
  await captureError(new Error(`ENQOR is misconfigured: ${problem}`), { kind: "server", route: "config:sms" });
  return { ok: false, detail: problem };
}

/**
 * Email settings (FIX-LIST M-1). If email itself is broken the alert email can't arrive either, which
 * is why this also fails /api/health: the outside uptime check is what tells you. Never throws.
 */
export async function emailConfigCheck(): Promise<Check> {
  const problem = emailConfigProblem();
  if (!problem) return { ok: true, detail: isProduction() ? "Live email (Resend)" : "Demo mode (not production)" };
  await captureError(new Error(`ENQOR is misconfigured: ${problem}`), { kind: "server", route: "config:email" });
  return { ok: false, detail: problem };
}

export async function healthReport(now = new Date()): Promise<{ status: HealthStatus; checks: Record<string, Check>; at: string }> {
  const db = adminDb();
  const checks: Record<string, Check> = {};
  checks.config = await configCheck();
  checks.email = await emailConfigCheck();
  const t0 = Date.now();
  try {
    const { error } = await db.from("organizations").select("id", { count: "exact", head: true });
    checks.database = error ? { ok: false, detail: error.message } : { ok: true, detail: `${Date.now() - t0} ms` };
  } catch (e) {
    checks.database = { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
  if (!checks.database.ok) return { status: "down", checks, at: now.toISOString() };

  const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
  const [beat, overdue, failedHour, openErrors] = await Promise.all([
    db.from("system_status").select("updated_at").eq("key", "runner").maybeSingle(),
    db.from("jobs").select("id", { count: "exact", head: true }).eq("status", "pending").lt("run_at", ago(OVERDUE_MIN)),
    db.from("jobs").select("id", { count: "exact", head: true }).eq("status", "failed").gte("updated_at", ago(60)),
    db.from("error_groups").select("fingerprint", { count: "exact", head: true }).is("resolved_at", null).gte("last_seen", ago(24 * 60)),
  ]);

  const beatAt = (beat.data as { updated_at?: string } | null)?.updated_at;
  const beatMin = beatAt ? Math.floor((now.getTime() - new Date(beatAt).getTime()) / 60_000) : null;
  checks.runner =
    beatMin == null
      ? { ok: false, detail: "Has never run" }
      : { ok: beatMin < RUNNER_STALE_MIN, detail: beatMin < 1 ? "Ran in the last minute" : `Last ran ${beatMin} min ago` };
  const late = overdue.count ?? 0;
  checks.queue = { ok: late === 0, detail: late ? `${late} due ${late === 1 ? "job" : "jobs"} waiting more than ${OVERDUE_MIN} min` : "Nothing overdue" };
  // Informational: failed jobs and errors don't make the service unhealthy on their own.
  checks.failedJobs = { ok: true, detail: `${failedHour.count ?? 0} failed in the last hour` };
  checks.errors = { ok: true, detail: `${openErrors.count ?? 0} open error groups seen in the last 24 h` };
  return { status: summarize(checks), checks, at: now.toISOString() };
}

// ---------------------------------------------------------------------------
// For the operator console (R.4)
// ---------------------------------------------------------------------------
export async function listErrorGroups(opts: { includeResolved?: boolean; limit?: number } = {}): Promise<ErrorGroup[]> {
  let q = adminDb().from("error_groups").select("*").order("last_seen", { ascending: false }).limit(opts.limit ?? 100);
  if (!opts.includeResolved) q = q.is("resolved_at", null);
  const { data } = await q;
  return (data ?? []) as ErrorGroup[];
}

/** Marks a group fixed. If it happens again it reopens and alerts. */
export async function resolveErrorGroup(fp: string) {
  await adminDb().from("error_groups").update({ resolved_at: new Date().toISOString() }).eq("fingerprint", fp);
}
