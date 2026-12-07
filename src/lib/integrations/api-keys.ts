import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { adminDb } from "@/lib/supabase/admin";
import type { Organization } from "@/lib/types";

/**
 * Module 7.2 — per-business API keys for server-to-server calls (e.g. POST /api/enquiries).
 *
 * The full key is returned once by createApiKey and never stored: the table keeps a SHA-256 hash
 * (keys are 256-bit random, so a plain hash is enough — no slow KDF needed), plus prefix + last 4
 * characters for display. Every query is scoped by org_id; callers must check the admin role first.
 */

export const API_KEY_PREFIX = "enq_live_";
const KEY_PATTERN = /^enq_live_[A-Za-z0-9_-]{43}$/;

export type ApiKey = {
  id: string;
  org_id: string;
  name: string;
  prefix: string;
  last4: string;
  created_by: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

/** Columns safe to send to the browser (never the hash). */
export const API_KEY_COLUMNS = "id, org_id, name, prefix, last4, created_by, created_at, last_used_at, revoked_at";

export function generateApiKey(): string {
  return API_KEY_PREFIX + randomBytes(32).toString("base64url");
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

export function isWellFormedApiKey(key: string): boolean {
  return KEY_PATTERN.test(key);
}

/** How a stored key is shown after creation: "enq_live_…a3f9". */
export function maskApiKey(k: Pick<ApiKey, "prefix" | "last4">): string {
  return `${k.prefix}…${k.last4}`;
}

export function cleanKeyName(raw: unknown): string {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) throw new Error("Give the key a name, e.g. “Website backend”.");
  return name;
}

/** Creates a key for the org. Returns the stored row and the full key (show it once, then forget it). */
export async function createApiKey(orgId: string, name: string, userId: string | null): Promise<{ key: string; row: ApiKey }> {
  const key = generateApiKey();
  const { data, error } = await adminDb()
    .from("api_keys")
    .insert({
      id: randomUUID(),
      org_id: orgId,
      name: cleanKeyName(name),
      key_hash: hashApiKey(key),
      prefix: API_KEY_PREFIX,
      last4: key.slice(-4),
      created_by: userId,
    })
    .select(API_KEY_COLUMNS)
    .single();
  if (error || !data) throw new Error("Couldn't create the key. Please try again.");
  return { key, row: data as ApiKey };
}

/** Revokes a key belonging to the org. Revoking twice is a no-op; another org's key is "not found". */
export async function revokeApiKey(orgId: string, keyId: string, userId: string | null): Promise<void> {
  const db = adminDb();
  const { data } = await db.from("api_keys").select("id, revoked_at").eq("id", keyId).eq("org_id", orgId).maybeSingle();
  if (!data) throw new Error("Key not found.");
  if (data.revoked_at) return;
  const { error } = await db
    .from("api_keys")
    .update({ revoked_at: new Date().toISOString(), revoked_by: userId })
    .eq("id", keyId)
    .eq("org_id", orgId);
  if (error) throw new Error("Couldn't revoke the key. Please try again.");
}

export async function listApiKeys(orgId: string): Promise<ApiKey[]> {
  const { data } = await adminDb()
    .from("api_keys")
    .select(API_KEY_COLUMNS)
    .eq("org_id", orgId)
    .order("created_at", { ascending: false });
  return (data ?? []) as ApiKey[];
}

export type ApiKeyCheck =
  | { ok: true; org: Organization; keyId: string }
  | { ok: false; status: 401; reason: "missing" | "malformed" | "unknown" | "revoked"; error: string };

const FAIL = {
  missing: "Missing API key. Send it as: Authorization: Bearer <key>",
  malformed: "That doesn't look like an ENQOR API key.",
  unknown: "Unknown API key.",
  revoked: "This API key has been revoked.",
} as const;

function fail(reason: keyof typeof FAIL): ApiKeyCheck {
  return { ok: false, status: 401, reason, error: FAIL[reason] };
}

/**
 * Checks the `Authorization: Bearer <key>` header. Never throws.
 * On success returns the business the key belongs to and records when it was last used.
 */
export async function verifyApiKey(req: Pick<Request, "headers">): Promise<ApiKeyCheck> {
  try {
    const header = req.headers.get("authorization")?.trim() ?? "";
    if (!header) return fail("missing");
    const m = /^Bearer\s+(\S+)$/i.exec(header);
    if (!m || !isWellFormedApiKey(m[1])) return fail("malformed");

    const db = adminDb();
    const { data: key } = await db
      .from("api_keys")
      .select("id, org_id, revoked_at")
      .eq("key_hash", hashApiKey(m[1]))
      .maybeSingle();
    if (!key) return fail("unknown");
    if (key.revoked_at) return fail("revoked");

    const { data: org } = await db.from("organizations").select("*").eq("id", key.org_id).maybeSingle();
    if (!org) return fail("unknown");

    await db.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", key.id).then(
      () => undefined,
      () => undefined, // usage stamp is best-effort
    );
    return { ok: true, org: org as Organization, keyId: key.id };
  } catch (e) {
    console.error("verifyApiKey", e);
    return fail("unknown");
  }
}
