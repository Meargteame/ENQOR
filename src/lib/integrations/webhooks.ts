import "server-only";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { adminDb } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { decryptSecret, encryptSecret } from "./crypto";

/**
 * Module 7.1 — outgoing webhooks.
 *
 * emitIntegrationEvent() (called from logEvent by Session A) turns an internal lead event into
 * public events, writes one delivery row per subscribed endpoint, and kicks the sender.
 * runDueWebhookDeliveries() (called from the cron route) sends due deliveries and retries
 * failures with backoff. Every request is signed: ENQOR-Signature: t=<unix>,v1=<hex hmac>
 * over "<t>.<raw body>" with the endpoint's secret.
 */

// ---------------------------------------------------------------------------------------------
// Event catalogue
// ---------------------------------------------------------------------------------------------

export const WEBHOOK_EVENTS = [
  { type: "lead.created", label: "New lead", hint: "Any new enquiry: call, text, form or email" },
  { type: "call.missed", label: "Missed call", hint: "A call nobody answered" },
  { type: "call.voicemail", label: "Voicemail left", hint: "A missed caller left a message (with the transcript)" },
  { type: "lead.assigned", label: "Lead assigned", hint: "Someone takes or is given a lead" },
  { type: "lead.customer_replied", label: "Customer replied", hint: "A text or email back from the customer" },
  { type: "appointment.booked", label: "Visit booked", hint: "A visit is put on the schedule" },
  { type: "quote.sent", label: "Quote sent", hint: "A quote goes to the customer" },
  { type: "quote.accepted", label: "Quote accepted", hint: "The customer says yes" },
  { type: "quote.declined", label: "Quote declined", hint: "The customer says no" },
  { type: "lead.booked", label: "Lead booked", hint: "A lead is marked booked" },
  { type: "lead.lost", label: "Lead lost", hint: "A lead is marked lost" },
  { type: "lead.status_changed", label: "Any status change", hint: "Every move between statuses" },
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number]["type"] | "ping";
const EVENT_TYPES = new Set<string>(WEBHOOK_EVENTS.map((e) => e.type));

/** Maps an internal lead_events type (+ data) to the public webhook events it raises. */
export function publicEventsFor(internalType: string, data: Record<string, unknown> = {}): WebhookEventType[] {
  switch (internalType) {
    case "created":
      return ["lead.created"];
    case "missed_call":
      return ["call.missed"];
    case "voicemail_ready":
      return ["call.voicemail"];
    case "assigned":
    case "claimed":
      return ["lead.assigned"];
    case "customer_replied":
      return ["lead.customer_replied"];
    case "appointment_booked":
      return ["appointment.booked"];
    case "quote_sent":
      return ["quote.sent"];
    case "quote_accepted":
      return ["quote.accepted"];
    case "quote_declined":
      return ["quote.declined"];
    case "status_changed": {
      const out: WebhookEventType[] = ["lead.status_changed"];
      if (data.to === "booked") out.push("lead.booked");
      if (data.to === "lost") out.push("lead.lost");
      return out;
    }
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------------------------
// Endpoint URLs: https only, no private addresses (unless WEBHOOKS_ALLOW_LOCAL=1 for local testing)
// ---------------------------------------------------------------------------------------------

const allowLocal = () => process.env.WEBHOOKS_ALLOW_LOCAL === "1";

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
    );
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s === "::" || s === "::1") return true;
    if (s.startsWith("::ffff:")) return isPrivateAddress(s.slice(7));
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith("ff");
  }
  return false;
}

function isLocalHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || isPrivateAddress(h);
}

/** Returns a cleaned URL or throws a message fit for the form. */
export function validateWebhookUrl(raw: unknown): string {
  const s = String(raw ?? "").trim();
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new Error("Enter a full web address, starting with https://");
  }
  if (u.username || u.password) throw new Error("Don't put a username or password in the address.");
  if (u.toString().length > 500) throw new Error("That address is too long.");
  const local = isLocalHostname(u.hostname);
  if (allowLocal() && (u.protocol === "http:" || u.protocol === "https:")) return u.toString();
  if (u.protocol !== "https:") throw new Error("The address must start with https://");
  if (local) throw new Error("That address points to a private network. Use a public https address.");
  return u.toString();
}

/** Send-time check: the hostname must not resolve to a private address (guards against DNS tricks). */
async function assertPublicTarget(url: string): Promise<void> {
  if (allowLocal()) return;
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) {
    throw new Error("Address resolves to a private network");
  }
}

// ---------------------------------------------------------------------------------------------
// Signing
// ---------------------------------------------------------------------------------------------

export const SIGNATURE_HEADER = "ENQOR-Signature";

export function generateWebhookSecret(): string {
  return "whsec_" + randomBytes(24).toString("base64url");
}

export function signPayload(secret: string, body: string, timestamp: number): string {
  const sig = createHmac("sha256", secret).update(`${timestamp}.${body}`, "utf8").digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

/** What a receiver does (documented on the page; also used in tests). Tolerance in seconds. */
export function verifyWebhookSignature(secret: string, body: string, header: string | null, toleranceSec = 300, now = Date.now()): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1) return false;
  if (Math.abs(now / 1000 - t) > toleranceSec) return false;
  const expected = Buffer.from(signPayload(secret, body, t).split("v1=")[1], "hex");
  const got = Buffer.from(parts.v1, "hex");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

// ---------------------------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------------------------

export type WebhookEndpoint = {
  id: string;
  org_id: string;
  url: string;
  description: string | null;
  events: string[];
  secret_last4: string;
  enabled: boolean;
  created_at: string;
};
export const ENDPOINT_COLUMNS = "id, org_id, url, description, events, secret_last4, enabled, created_at";
export const MAX_ENDPOINTS = 10;

export function cleanEvents(raw: unknown[]): string[] {
  const picked = [...new Set(raw.map(String))].filter((e) => EVENT_TYPES.has(e));
  if (!picked.length) throw new Error("Pick at least one event to send.");
  return WEBHOOK_EVENTS.map((e) => e.type).filter((t) => picked.includes(t));
}

export async function createEndpoint(
  orgId: string,
  input: { url: unknown; description?: unknown; events: unknown[] },
  userId: string | null,
): Promise<{ secret: string; row: WebhookEndpoint }> {
  const url = validateWebhookUrl(input.url);
  const events = cleanEvents(input.events);
  const description = String(input.description ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || null;
  const db = adminDb();
  const { data: existing } = await db.from("webhook_endpoints").select("id").eq("org_id", orgId);
  if ((existing ?? []).length >= MAX_ENDPOINTS) throw new Error(`You can have up to ${MAX_ENDPOINTS} endpoints.`);

  const secret = generateWebhookSecret();
  const { data, error } = await db
    .from("webhook_endpoints")
    .insert({
      id: randomUUID(),
      org_id: orgId,
      url,
      description,
      events,
      secret_enc: encryptSecret(secret),
      secret_last4: secret.slice(-4),
      enabled: true,
      created_by: userId,
    })
    .select(ENDPOINT_COLUMNS)
    .single();
  if (error || !data) throw new Error("Couldn't add the endpoint. Please try again.");
  const { id, org_id, url: savedUrl, description: d, events: ev, secret_last4, enabled, created_at } = data as WebhookEndpoint;
  return { secret, row: { id, org_id, url: savedUrl, description: d, events: ev, secret_last4, enabled, created_at } };
}

async function ownEndpoint(orgId: string, id: string) {
  const { data } = await adminDb().from("webhook_endpoints").select("id").eq("id", id).eq("org_id", orgId).maybeSingle();
  if (!data) throw new Error("Endpoint not found.");
}

export async function updateEndpoint(orgId: string, id: string, patch: { events?: unknown[]; enabled?: boolean }): Promise<void> {
  await ownEndpoint(orgId, id);
  const update: Record<string, unknown> = {};
  if (patch.events) update.events = cleanEvents(patch.events);
  if (typeof patch.enabled === "boolean") update.enabled = patch.enabled;
  const { error } = await adminDb().from("webhook_endpoints").update(update).eq("id", id).eq("org_id", orgId);
  if (error) throw new Error("Couldn't save. Please try again.");
}

export async function deleteEndpoint(orgId: string, id: string): Promise<void> {
  await ownEndpoint(orgId, id);
  const db = adminDb();
  await db.from("webhook_deliveries").delete().eq("endpoint_id", id).eq("org_id", orgId);
  const { error } = await db.from("webhook_endpoints").delete().eq("id", id).eq("org_id", orgId);
  if (error) throw new Error("Couldn't remove the endpoint. Please try again.");
}

export async function listEndpoints(orgId: string): Promise<WebhookEndpoint[]> {
  const { data } = await adminDb().from("webhook_endpoints").select(ENDPOINT_COLUMNS).eq("org_id", orgId).order("created_at");
  return (data ?? []) as WebhookEndpoint[];
}

// ---------------------------------------------------------------------------------------------
// Deliveries
// ---------------------------------------------------------------------------------------------

export type WebhookDelivery = {
  id: string;
  org_id: string;
  endpoint_id: string;
  event_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  status: "pending" | "sending" | "succeeded" | "failed";
  attempts: number;
  max_attempts: number;
  next_attempt_at: string;
  last_status_code: number | null;
  last_error: string | null;
  last_duration_ms: number | null;
  delivered_at: string | null;
  created_at: string;
};
export const DELIVERY_COLUMNS =
  "id, org_id, endpoint_id, event_id, event_type, status, attempts, max_attempts, next_attempt_at, last_status_code, last_error, last_duration_ms, delivered_at, created_at";

/** Wait before attempt n+1 after attempt n failed (attempt 6 is the last). */
export const RETRY_DELAYS_SEC = [60, 5 * 60, 30 * 60, 2 * 3600, 6 * 3600];
export const MAX_ATTEMPTS = RETRY_DELAYS_SEC.length + 1;

export async function listDeliveries(orgId: string, limit = 25): Promise<WebhookDelivery[]> {
  const { data } = await adminDb()
    .from("webhook_deliveries")
    .select(DELIVERY_COLUMNS)
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as WebhookDelivery[];
}

type LeadRef = { id: string; org_id: string };

async function leadSnapshot(leadId: string, orgId: string) {
  const { data } = await adminDb()
    .from("leads")
    .select("id, name, phone, email, address, status, source, service_type, urgency, created_at")
    .eq("id", leadId)
    .eq("org_id", orgId)
    .maybeSingle();
  return data ? { ...data, url: `${env.baseUrl()}/leads/${data.id}` } : { id: leadId };
}

/**
 * Entry point for Session A's logEvent. Safe to call anywhere: never throws, does nothing when the
 * business has no endpoints for the event. Pass { deliverNow: false } to only queue (tests).
 */
export async function emitIntegrationEvent(
  lead: LeadRef,
  internalType: string,
  data: Record<string, unknown> = {},
  opts: { deliverNow?: boolean } = {},
): Promise<number> {
  try {
    const types = publicEventsFor(internalType, data);
    if (!types.length) return 0;
    const db = adminDb();
    const { data: endpoints } = await db
      .from("webhook_endpoints")
      .select("id, events")
      .eq("org_id", lead.org_id)
      .eq("enabled", true);
    const targets = (endpoints ?? []) as Array<{ id: string; events: string[] }>;
    if (!targets.length) return 0;

    const { data: org } = await db.from("organizations").select("id, name").eq("id", lead.org_id).maybeSingle();
    const snapshot = await leadSnapshot(lead.id, lead.org_id);
    const now = new Date().toISOString();
    const rows: Record<string, unknown>[] = [];
    for (const type of types) {
      const eventId = randomUUID();
      const payload = { id: eventId, type, created_at: now, business: org ? { id: org.id, name: org.name } : { id: lead.org_id }, lead: snapshot, data };
      for (const ep of targets.filter((t) => t.events.includes(type))) {
        rows.push({
          id: randomUUID(), org_id: lead.org_id, endpoint_id: ep.id, event_id: eventId, event_type: type, payload,
          status: "pending", attempts: 0, max_attempts: MAX_ATTEMPTS, next_attempt_at: now,
        });
      }
    }
    if (!rows.length) return 0;
    const { error } = await db.from("webhook_deliveries").insert(rows);
    if (error) throw error;
    if (opts.deliverNow !== false) void runDueWebhookDeliveries().catch((e) => console.error("webhook kick", e));
    return rows.length;
  } catch (e) {
    console.error("emitIntegrationEvent", e);
    return 0;
  }
}

/** Sends due deliveries. Called from the cron route and after each emit. */
export async function runDueWebhookDeliveries(limit = 25): Promise<{ sent: number; failed: number }> {
  const { data, error } = await adminDb().rpc("claim_webhook_deliveries", { p_limit: limit });
  if (error) throw new Error(`claim_webhook_deliveries: ${error.message}`);
  let sent = 0;
  let failed = 0;
  for (const d of (data ?? []) as WebhookDelivery[]) {
    if (await deliverClaimed(d)) sent++;
    else failed++;
  }
  return { sent, failed };
}

/** One HTTP attempt for a claimed delivery (status 'sending', attempts already incremented). */
async function deliverClaimed(d: WebhookDelivery): Promise<boolean> {
  const db = adminDb();
  const { data: ep } = await db
    .from("webhook_endpoints")
    .select("id, url, secret_enc, enabled")
    .eq("id", d.endpoint_id)
    .eq("org_id", d.org_id)
    .maybeSingle();

  const started = Date.now();
  let code: number | null = null;
  let err: string | null = null;
  let final = false;

  if (!ep || !ep.enabled) {
    err = ep ? "Endpoint is turned off" : "Endpoint was removed";
    final = true;
  } else {
    try {
      await assertPublicTarget(ep.url);
      const body = JSON.stringify(d.payload);
      const res = await fetch(ep.url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers: {
          "content-type": "application/json",
          "user-agent": "ENQOR-Webhooks/1",
          "enqor-event": d.event_type,
          "enqor-delivery": d.id,
          [SIGNATURE_HEADER.toLowerCase()]: signPayload(decryptSecret(ep.secret_enc), body, Math.floor(Date.now() / 1000)),
        },
        body,
      });
      code = res.status;
      await res.body?.cancel().catch(() => undefined);
      if (!res.ok) err = res.status >= 300 && res.status < 400 ? `Redirect (${res.status}) — redirects aren't followed` : `HTTP ${res.status}`;
    } catch (e) {
      err = e instanceof Error ? (e.name === "TimeoutError" ? "Timed out after 10s" : e.message) : String(e);
    }
  }

  const ms = Date.now() - started;
  if (!err) {
    await db
      .from("webhook_deliveries")
      .update({ status: "succeeded", delivered_at: new Date().toISOString(), last_status_code: code, last_error: null, last_duration_ms: ms, locked_at: null })
      .eq("id", d.id);
    return true;
  }
  const giveUp = final || d.attempts >= d.max_attempts;
  const delay = RETRY_DELAYS_SEC[Math.min(d.attempts, RETRY_DELAYS_SEC.length) - 1] ?? RETRY_DELAYS_SEC[0];
  await db
    .from("webhook_deliveries")
    .update({
      status: giveUp ? "failed" : "pending",
      next_attempt_at: giveUp ? d.next_attempt_at : new Date(Date.now() + delay * 1000).toISOString(),
      last_status_code: code,
      last_error: err.slice(0, 300),
      last_duration_ms: ms,
      locked_at: null,
    })
    .eq("id", d.id);
  return false;
}

/** Claims one delivery of this org right now (for "Send test" and "Retry"). */
async function sendNow(orgId: string, deliveryId: string): Promise<WebhookDelivery> {
  const db = adminDb();
  const { data } = await db.from("webhook_deliveries").select("*").eq("id", deliveryId).eq("org_id", orgId).maybeSingle();
  if (!data) throw new Error("Delivery not found.");
  const d = data as WebhookDelivery;
  if (d.status === "sending" || d.status === "succeeded") return d;
  const claimed = { ...d, status: "sending" as const, attempts: d.attempts + 1, max_attempts: Math.max(d.max_attempts, d.attempts + 1) };
  await db
    .from("webhook_deliveries")
    .update({ status: "sending", attempts: claimed.attempts, max_attempts: claimed.max_attempts, locked_at: new Date().toISOString() })
    .eq("id", d.id)
    .eq("org_id", orgId);
  await deliverClaimed(claimed);
  const { data: after } = await db.from("webhook_deliveries").select(DELIVERY_COLUMNS).eq("id", d.id).maybeSingle();
  return after as WebhookDelivery;
}

/** Sends a "ping" event to one endpoint immediately and returns the result. */
export async function sendTestEvent(orgId: string, endpointId: string): Promise<WebhookDelivery> {
  await ownEndpoint(orgId, endpointId);
  const db = adminDb();
  const { data: org } = await db.from("organizations").select("id, name").eq("id", orgId).maybeSingle();
  const id = randomUUID();
  const eventId = randomUUID();
  const now = new Date().toISOString();
  await db.from("webhook_deliveries").insert({
    id, org_id: orgId, endpoint_id: endpointId, event_id: eventId, event_type: "ping",
    payload: { id: eventId, type: "ping", created_at: now, business: org ? { id: org.id, name: org.name } : { id: orgId }, data: { message: "Test event from ENQOR" } },
    status: "pending", attempts: 0, max_attempts: 1, next_attempt_at: now,
  });
  return sendNow(orgId, id);
}

/** Tries a failed delivery once more, right now. */
export async function retryDelivery(orgId: string, deliveryId: string): Promise<WebhookDelivery> {
  return sendNow(orgId, deliveryId);
}
