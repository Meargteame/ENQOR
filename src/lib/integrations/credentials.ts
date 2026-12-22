import "server-only";
import { randomUUID } from "node:crypto";
import { adminDb } from "@/lib/supabase/admin";
import { decryptSecret, encryptSecret, needsReencrypt } from "./crypto";

/**
 * R.3 — per-business provider credentials, encrypted at rest and never sent to the browser.
 *
 * Pages get CredentialSummary (hints only). getCredentials() returns decrypted fields and is for
 * server code that talks to the provider (L.2 Twilio, L.3 email, 7.3 CRM).
 */

export type FieldSpec = {
  key: string;
  label: string;
  secret: boolean;          // secret → shown as last 4 only; blank on save keeps the stored value
  required: boolean;
  pattern?: RegExp;
  hint: string;             // help under the field / error text
  placeholder?: string;
};

export type ProviderSpec = {
  id: "twilio" | "resend" | "housecallpro" | "jobber";
  name: string;
  purpose: string;
  fields: FieldSpec[];
  /** One read-only request that proves the credentials work. Returns null when OK, else the reason. */
  test: (f: Record<string, string>) => Promise<string | null>;
};

async function check(res: Response, what: string): Promise<string | null> {
  await res.body?.cancel().catch(() => undefined);
  if (res.ok) return null;
  if (res.status === 401 || res.status === 403) return `${what} rejected these details (HTTP ${res.status}).`;
  return `${what} answered HTTP ${res.status}.`;
}

export const PROVIDERS: Record<ProviderSpec["id"], ProviderSpec> = {
  twilio: {
    id: "twilio",
    name: "Twilio",
    purpose: "Calls and texts from your own Twilio account",
    fields: [
      { key: "account_sid", label: "Account SID", secret: false, required: true, pattern: /^AC[0-9a-fA-F]{32}$/, hint: "Starts with AC, 34 characters. Twilio Console → Account info.", placeholder: "AC…" },
      { key: "auth_token", label: "Auth token", secret: true, required: true, pattern: /^[0-9a-fA-F]{32}$/, hint: "32 characters, next to the Account SID." },
      { key: "messaging_service_sid", label: "Messaging service SID (optional)", secret: false, required: false, pattern: /^MG[0-9a-fA-F]{32}$/, hint: "Starts with MG. Needed for A2P 10DLC registered texting.", placeholder: "MG…" },
    ],
    test: async (f) =>
      check(
        await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(f.account_sid)}.json`, {
          headers: { authorization: "Basic " + Buffer.from(`${f.account_sid}:${f.auth_token}`).toString("base64") },
          signal: AbortSignal.timeout(10_000),
        }),
        "Twilio",
      ),
  },
  resend: {
    id: "resend",
    name: "Resend",
    purpose: "Emails from your own Resend account and domain",
    fields: [
      { key: "api_key", label: "API key", secret: true, required: true, pattern: /^re_[A-Za-z0-9_]{10,}$/, hint: "Starts with re_. Resend → API keys.", placeholder: "re_…" },
      { key: "from", label: "Send from", secret: false, required: true, pattern: /^(?:[^<>@]{1,60} <)?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/, hint: "An address on your verified domain, e.g. Rivera HVAC <office@example.com>", placeholder: "Your business <office@yourdomain.com>" },
    ],
    test: async (f) =>
      check(
        await fetch("https://api.resend.com/domains", { headers: { authorization: `Bearer ${f.api_key}` }, signal: AbortSignal.timeout(10_000) }),
        "Resend",
      ),
  },
  // R-4: direct CRM connections. New leads are pushed by the "crm_push" job (src/lib/integrations/crm.ts).
  housecallpro: {
    id: "housecallpro",
    name: "Housecall Pro",
    purpose: "Every new ENQOR lead appears in Housecall Pro as a lead, with the customer",
    fields: [
      {
        key: "api_key",
        label: "API key",
        secret: true,
        required: true,
        pattern: /^[A-Za-z0-9._-]{16,200}$/,
        hint: "Housecall Pro → App Store → API Key Management → Generate API key, with full access. Needs the MAX plan and an admin login.",
      },
    ],
    test: async (f) =>
      check(
        await fetch("https://api.housecallpro.com/customers?page_size=1", { headers: { authorization: `Token ${f.api_key}`, accept: "application/json" }, signal: AbortSignal.timeout(10_000) }),
        "Housecall Pro",
      ),
  },
  jobber: {
    id: "jobber",
    name: "Jobber",
    purpose: "Every new ENQOR lead appears in Jobber as a client with a new request",
    // Filled in by the "Connect with Jobber" sign-in (OAuth), never typed by hand.
    fields: [
      { key: "access_token", label: "Access token", secret: true, required: true, hint: "Set by Connect with Jobber." },
      { key: "refresh_token", label: "Refresh token", secret: true, required: true, hint: "Set by Connect with Jobber." },
      { key: "expires_at", label: "Expires", secret: false, required: false, hint: "Set by Connect with Jobber." },
    ],
    test: async (f) =>
      check(
        await fetch("https://api.getjobber.com/api/graphql", {
          method: "POST",
          headers: { authorization: `Bearer ${f.access_token}`, "content-type": "application/json", "x-jobber-graphql-version": process.env.JOBBER_API_VERSION || "2026-05-12" },
          body: JSON.stringify({ query: "query { clients(first: 1) { nodes { id } } }" }),
          signal: AbortSignal.timeout(10_000),
        }),
        "Jobber",
      ),
  },
};

export function providerSpec(id: string): ProviderSpec {
  const p = PROVIDERS[id as ProviderSpec["id"]];
  if (!p) throw new Error("Unknown provider.");
  return p;
}

export type CredentialSummary = {
  provider: ProviderSpec["id"];
  hints: Record<string, string>;
  status: "unchecked" | "ok" | "failed";
  last_checked_at: string | null;
  last_error: string | null;
  updated_at: string;
};
const SUMMARY_COLUMNS = "provider, hints, status, last_checked_at, last_error, updated_at";

export function hintFor(field: FieldSpec, value: string): string {
  return field.secret ? `…${value.slice(-4)}` : value;
}

/** Validates the form input against the spec, keeping stored secrets where the field is left blank. */
export function mergeFields(spec: ProviderSpec, input: Record<string, unknown>, existing: Record<string, string> | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of spec.fields) {
    let v = String(input[f.key] ?? "").trim();
    if (!v && f.secret && existing?.[f.key]) v = existing[f.key];
    if (!v) {
      if (f.required) throw new Error(`${f.label} is required.`);
      continue;
    }
    if (v.length > 300) throw new Error(`${f.label} is too long.`);
    if (f.pattern && !f.pattern.test(v)) throw new Error(`${f.label} doesn't look right. ${f.hint}`);
    out[f.key] = v;
  }
  return out;
}

async function loadRow(orgId: string, provider: string) {
  const { data, error } = await adminDb()
    .from("integration_credentials")
    .select("id, secrets_enc")
    .eq("org_id", orgId)
    .eq("provider", provider)
    .maybeSingle();
  // Not the same as "nothing saved": a webhook must fail loudly so Twilio uses the number's backup.
  if (error) throw new Error(`Could not read the saved ${provider} connection: ${error.message}`);
  return data as { id: string; secrets_enc: string } | null;
}

/** Server only. Decrypted fields, or null when the business hasn't saved this provider. */
export async function getCredentials(orgId: string, provider: ProviderSpec["id"]): Promise<Record<string, string> | null> {
  const row = await loadRow(orgId, provider);
  return row ? (JSON.parse(decryptSecret(row.secrets_enc)) as Record<string, string>) : null;
}

export async function saveCredentials(orgId: string, provider: string, input: Record<string, unknown>, userId: string | null): Promise<CredentialSummary> {
  const spec = providerSpec(provider);
  const row = await loadRow(orgId, spec.id);
  const existing = row ? (JSON.parse(decryptSecret(row.secrets_enc)) as Record<string, string>) : null;
  const fields = mergeFields(spec, input, existing);
  const hints = Object.fromEntries(spec.fields.filter((f) => fields[f.key]).map((f) => [f.key, hintFor(f, fields[f.key])]));
  const values = {
    secrets_enc: encryptSecret(JSON.stringify(fields)),
    hints,
    status: "unchecked",
    last_checked_at: null,
    last_error: null,
    updated_by: userId,
  };
  const db = adminDb();
  const { error } = row
    ? await db.from("integration_credentials").update(values).eq("id", row.id).eq("org_id", orgId)
    : await db.from("integration_credentials").insert({ id: randomUUID(), org_id: orgId, provider: spec.id, created_by: userId, ...values });
  if (error) throw new Error("Couldn't save. Please try again.");
  return (await getSummary(orgId, spec.id))!;
}

export async function deleteCredentials(orgId: string, provider: string): Promise<void> {
  const spec = providerSpec(provider);
  const { error } = await adminDb().from("integration_credentials").delete().eq("org_id", orgId).eq("provider", spec.id);
  if (error) throw new Error("Couldn't remove. Please try again.");
}

export async function getSummary(orgId: string, provider: ProviderSpec["id"]): Promise<CredentialSummary | null> {
  const { data } = await adminDb()
    .from("integration_credentials")
    .select(SUMMARY_COLUMNS)
    .eq("org_id", orgId)
    .eq("provider", provider)
    .maybeSingle();
  if (!data) return null;
  const { provider: p, hints, status, last_checked_at, last_error, updated_at } = data as CredentialSummary;
  return { provider: p, hints, status, last_checked_at, last_error, updated_at };
}

export async function listSummaries(orgId: string): Promise<CredentialSummary[]> {
  const { data } = await adminDb().from("integration_credentials").select(SUMMARY_COLUMNS).eq("org_id", orgId);
  return ((data ?? []) as CredentialSummary[]).map(({ provider, hints, status, last_checked_at, last_error, updated_at }) => ({
    provider, hints, status, last_checked_at, last_error, updated_at,
  }));
}

/** Runs the provider's read-only check and records the result. Never throws for a provider failure. */
export async function testCredentials(orgId: string, provider: string): Promise<CredentialSummary> {
  const spec = providerSpec(provider);
  const fields = await getCredentials(orgId, spec.id);
  if (!fields) throw new Error("Nothing saved to test yet.");
  let err: string | null;
  try {
    err = await spec.test(fields);
  } catch (e) {
    err = e instanceof Error ? (e.name === "TimeoutError" ? `${spec.name} didn't answer within 10 seconds.` : `Couldn't reach ${spec.name}: ${e.message}`) : "Check failed.";
  }
  await adminDb()
    .from("integration_credentials")
    .update({ status: err ? "failed" : "ok", last_checked_at: new Date().toISOString(), last_error: err?.slice(0, 300) ?? null })
    .eq("org_id", orgId)
    .eq("provider", spec.id);
  return (await getSummary(orgId, spec.id))!;
}

/**
 * Key rotation: re-encrypts every stored credential and webhook secret that isn't under the
 * current key. Safe to run repeatedly. Returns how many values changed.
 */
/** How many stored secrets aren't under the current key yet (for the operator console). */
export async function reencryptStatus(): Promise<{ total: number; stale: number }> {
  const db = adminDb();
  const [{ data: creds }, { data: eps }] = await Promise.all([
    db.from("integration_credentials").select("secrets_enc"),
    db.from("webhook_endpoints").select("secret_enc"),
  ]);
  const values = [
    ...((creds ?? []) as Array<{ secrets_enc: string }>).map((r) => r.secrets_enc),
    ...((eps ?? []) as Array<{ secret_enc: string }>).map((r) => r.secret_enc),
  ];
  return { total: values.length, stale: values.filter(needsReencrypt).length };
}

export async function reencryptAll(): Promise<{ credentials: number; webhooks: number }> {
  const db = adminDb();
  let credentials = 0;
  let webhooks = 0;
  const { data: creds } = await db.from("integration_credentials").select("id, secrets_enc");
  for (const r of (creds ?? []) as Array<{ id: string; secrets_enc: string }>) {
    if (!needsReencrypt(r.secrets_enc)) continue;
    await db.from("integration_credentials").update({ secrets_enc: encryptSecret(decryptSecret(r.secrets_enc)) }).eq("id", r.id);
    credentials++;
  }
  const { data: eps } = await db.from("webhook_endpoints").select("id, secret_enc");
  for (const r of (eps ?? []) as Array<{ id: string; secret_enc: string }>) {
    if (!needsReencrypt(r.secret_enc)) continue;
    await db.from("webhook_endpoints").update({ secret_enc: encryptSecret(decryptSecret(r.secret_enc)) }).eq("id", r.id);
    webhooks++;
  }
  return { credentials, webhooks };
}
