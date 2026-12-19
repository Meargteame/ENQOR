/**
 * R-4: direct CRM connections. When a new lead is created, a "crm_push" job (queued by logEvent,
 * run ~2 minutes later so a voicemail transcript can be included) creates it in each CRM the
 * business connected:
 *   - Housecall Pro: POST /leads with the customer (API key, MAX plan, `Authorization: Token <key>`).
 *   - Jobber: clientCreate + requestCreate over GraphQL (OAuth; tokens refreshed here).
 * A returning customer (same ENQOR customer as an earlier pushed lead) reuses the CRM's customer or
 * client instead of making a duplicate. Each push is recorded as a "crm_synced" lead event, which
 * also makes retries safe. Errors are ProviderErrors: the runner retries temporary ones and alerts
 * the business after the last attempt.
 */
import "server-only";
import { env } from "@/lib/env";
import { adminDb } from "@/lib/supabase/admin";
import { ProviderError } from "@/lib/integrations/sms";
import { getCredentials, saveCredentials } from "@/lib/integrations/credentials";
import { SERVICE_LABEL, SOURCE_LABEL, type Lead } from "@/lib/types";
import { logEvent } from "@/lib/workflows/engine";

export const CRM_PROVIDERS = ["housecallpro", "jobber"] as const;
export type CrmProvider = (typeof CRM_PROVIDERS)[number];
export const CRM_NAME: Record<CrmProvider, string> = { housecallpro: "Housecall Pro", jobber: "Jobber" };

// ---------------------------------------------------------------------------
// What we send: the same summary for every CRM
// ---------------------------------------------------------------------------
export type LeadSummary = {
  firstName: string;
  lastName: string;
  phone10: string | null;
  email: string | null;
  title: string;
  notes: string;
};

/** 10-digit US number (what CRMs expect), or null. */
export function tenDigits(phone: string | null): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) return d.slice(1);
  return d.length === 10 ? d : null;
}

export function summarize(lead: Lead, extras: { voicemail?: string | null; link: string }): LeadSummary {
  const parts = (lead.name ?? "").trim().split(/\s+/).filter(Boolean);
  const phone10 = tenDigits(lead.phone);
  const pretty = phone10 ? `(${phone10.slice(0, 3)}) ${phone10.slice(3, 6)}-${phone10.slice(6)}` : null;
  const service = SERVICE_LABEL[lead.service_type] ?? "Service";
  const source = (SOURCE_LABEL[lead.source] ?? lead.source).toLowerCase();
  const lines = [
    `New lead from ENQOR (${source}).`,
    `Service: ${service}${lead.urgency === "emergency" ? " · URGENT" : ""}`,
    lead.address ? `Address: ${lead.address}` : null,
    lead.message ? `What they said: ${lead.message}` : null,
    extras.voicemail ? `Voicemail: “${extras.voicemail}”` : null,
    `Open in ENQOR: ${extras.link}`,
  ].filter(Boolean);
  return {
    firstName: parts[0] ?? "Caller",
    lastName: parts.slice(1).join(" ") || (parts.length ? "" : pretty ?? "(ENQOR lead)"),
    phone10,
    email: lead.email,
    title: `${service}${lead.urgency === "emergency" ? " (urgent)" : ""} · ${source} via ENQOR`.slice(0, 120),
    notes: lines.join("\n").slice(0, 4000),
  };
}

// ---------------------------------------------------------------------------
// Bookkeeping in lead_events (no new tables)
// ---------------------------------------------------------------------------
type Synced = { provider: CrmProvider; remote_id: string; remote_customer_id: string | null };

async function syncedEvents(leadIds: string[]): Promise<Synced[]> {
  if (!leadIds.length) return [];
  const { data } = await adminDb().from("lead_events").select("data").in("lead_id", leadIds).eq("type", "crm_synced");
  return ((data ?? []) as Array<{ data: Synced }>).map((r) => r.data);
}

/** The CRM's id for this customer, if an earlier lead of the same ENQOR customer was pushed. */
async function knownRemoteCustomer(lead: Lead, provider: CrmProvider): Promise<string | null> {
  if (!lead.customer_id) return null;
  const { data } = await adminDb().from("leads").select("id").eq("org_id", lead.org_id).eq("customer_id", lead.customer_id);
  const ids = ((data ?? []) as Array<{ id: string }>).map((r) => r.id).filter((id) => id !== lead.id);
  return (await syncedEvents(ids)).find((s) => s.provider === provider && s.remote_customer_id)?.remote_customer_id ?? null;
}

async function latestVoicemail(leadId: string): Promise<string | null> {
  const { data } = await adminDb().from("lead_events").select("data, created_at").eq("lead_id", leadId).eq("type", "voicemail").order("created_at", { ascending: false }).limit(1);
  const t = (data?.[0] as { data?: { transcript?: string | null } } | undefined)?.data?.transcript;
  return t ? t.slice(0, 1000) : null;
}

/** HTTP status → ProviderError: auth and bad-request failures won't fix themselves; the rest are retried. */
function httpError(name: string, status: number, detail: string): ProviderError {
  if (status === 401 || status === 403) return new ProviderError(`${name} rejected ENQOR's access (HTTP ${status}). Reconnect it in Integrations.`, false);
  if (status === 400 || status === 404 || status === 422) return new ProviderError(`${name} refused the lead (HTTP ${status})${detail ? `: ${detail}` : ""}.`, false);
  return new ProviderError(`${name} answered HTTP ${status}${detail ? `: ${detail}` : ""}.`, true);
}

async function fetchJson(name: string, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    throw new ProviderError(`Couldn't reach ${name}: ${e instanceof Error ? e.message : String(e)}`, true);
  }
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const detail = String((json.message ?? json.error ?? json.errors ?? text) || "").slice(0, 200);
    throw httpError(name, res.status, typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 200));
  }
  return json;
}

// ---------------------------------------------------------------------------
// Housecall Pro
// ---------------------------------------------------------------------------
const HCP = "https://api.housecallpro.com";

async function pushHousecallPro(orgId: string, s: LeadSummary, remoteCustomer: string | null): Promise<Synced> {
  const creds = await getCredentials(orgId, "housecallpro");
  if (!creds?.api_key) throw new ProviderError("Housecall Pro isn't connected any more.", false);
  const body = remoteCustomer
    ? { customer_id: remoteCustomer, lead_source: "ENQOR" }
    : {
        customer: {
          first_name: s.firstName,
          last_name: s.lastName,
          ...(s.email ? { email: s.email } : {}),
          ...(s.phone10 ? { mobile_number: s.phone10 } : {}),
          notes: s.notes,
          lead_source: "ENQOR",
        },
        lead_source: "ENQOR",
      };
  const json = await fetchJson("Housecall Pro", `${HCP}/leads`, {
    method: "POST",
    headers: { authorization: `Token ${creds.api_key}`, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const id = json.id ?? (json.lead as { id?: unknown } | undefined)?.id;
  if (!id) throw new ProviderError("Housecall Pro accepted the lead but didn't return its id.", false);
  const customerId = (json.customer as { id?: unknown } | undefined)?.id ?? json.customer_id ?? remoteCustomer;
  return { provider: "housecallpro", remote_id: String(id), remote_customer_id: customerId ? String(customerId) : null };
}

// ---------------------------------------------------------------------------
// Jobber (OAuth + GraphQL)
// ---------------------------------------------------------------------------
const JOBBER_API = "https://api.getjobber.com/api/graphql";
export const JOBBER_AUTHORIZE = "https://api.getjobber.com/api/oauth/authorize";
export const JOBBER_TOKEN = "https://api.getjobber.com/api/oauth/token";
export const jobberVersion = () => process.env.JOBBER_API_VERSION || "2026-05-12";
export const jobberConfigured = () => Boolean(process.env.JOBBER_CLIENT_ID && process.env.JOBBER_CLIENT_SECRET);
/** One-time state for the Connect with Jobber sign-in (cookie: <state>.<orgId>). */
export const JOBBER_STATE_COOKIE = "enqor_jobber_state";
export const jobberRedirectUri = () => `${env.baseUrl()}/integrations/jobber/callback`;

/** When an access token expires: expires_in if Jobber sent it, else the JWT's exp, else in 55 minutes. */
export function tokenExpiry(json: { access_token?: string; expires_in?: number }, now = Date.now()): string {
  if (typeof json.expires_in === "number") return new Date(now + json.expires_in * 1000).toISOString();
  try {
    const payload = JSON.parse(Buffer.from(String(json.access_token).split(".")[1], "base64url").toString("utf8")) as { exp?: number };
    if (payload.exp) return new Date(payload.exp * 1000).toISOString();
  } catch {
    /* not a JWT */
  }
  return new Date(now + 55 * 60_000).toISOString();
}

/** Trades an authorization code (connect) or a refresh token for tokens, and saves them. */
export async function jobberTokens(orgId: string, grant: { code: string } | { refresh_token: string }, userId: string | null) {
  const form = new URLSearchParams({
    client_id: process.env.JOBBER_CLIENT_ID ?? "",
    client_secret: process.env.JOBBER_CLIENT_SECRET ?? "",
    ...("code" in grant ? { grant_type: "authorization_code", code: grant.code, redirect_uri: jobberRedirectUri() } : { grant_type: "refresh_token", refresh_token: grant.refresh_token }),
  });
  const json = (await fetchJson("Jobber", JOBBER_TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form })) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!json.access_token) throw new ProviderError("Jobber didn't return an access token.", false);
  const refresh = json.refresh_token ?? ("refresh_token" in grant ? grant.refresh_token : "");
  await saveCredentials(orgId, "jobber", { access_token: json.access_token, refresh_token: refresh, expires_at: tokenExpiry(json) }, userId);
  return json.access_token;
}

async function jobberAccessToken(orgId: string): Promise<string> {
  const creds = await getCredentials(orgId, "jobber");
  if (!creds?.access_token) throw new ProviderError("Jobber isn't connected any more.", false);
  const expiresAt = Date.parse(creds.expires_at ?? "");
  if (Number.isFinite(expiresAt) && expiresAt - Date.now() > 120_000) return creds.access_token;
  if (!creds.refresh_token) throw new ProviderError("Jobber's sign-in expired. Reconnect Jobber in Integrations.", false);
  return jobberTokens(orgId, { refresh_token: creds.refresh_token }, null);
}

async function jobberGql<T>(orgId: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const token = await jobberAccessToken(orgId);
  const json = await fetchJson("Jobber", JOBBER_API, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-jobber-graphql-version": jobberVersion() },
    body: JSON.stringify({ query, variables }),
  });
  const errors = json.errors as Array<{ message?: string }> | undefined;
  if (errors?.length) throw new ProviderError(`Jobber: ${errors.map((e) => e.message).join("; ").slice(0, 200)}`, false);
  return json.data as T;
}

type UserErrors = Array<{ message: string }> | null | undefined;
const userErrorText = (e: UserErrors) => (e?.length ? e.map((x) => x.message).join("; ").slice(0, 200) : null);

async function pushJobber(orgId: string, s: LeadSummary, remoteClient: string | null): Promise<Synced> {
  let clientId = remoteClient;
  if (!clientId) {
    const input: Record<string, unknown> = { firstName: s.firstName, lastName: s.lastName || undefined };
    if (s.phone10) input.phones = [{ number: s.phone10, primary: true, description: "MAIN" }];
    if (s.email) input.emails = [{ address: s.email, primary: true, description: "MAIN" }];
    const r = await jobberGql<{ clientCreate: { client: { id: string } | null; userErrors: UserErrors } }>(
      orgId,
      "mutation($input: ClientCreateInput!) { clientCreate(input: $input) { client { id } userErrors { message path } } }",
      { input },
    );
    const err = userErrorText(r.clientCreate.userErrors);
    if (err || !r.clientCreate.client) throw new ProviderError(`Jobber refused the client: ${err ?? "no client returned"}`, false);
    clientId = r.clientCreate.client.id;
  }
  const r = await jobberGql<{ requestCreate: { request: { id: string } | null; userErrors: UserErrors } }>(
    orgId,
    "mutation($input: RequestCreateInput!) { requestCreate(input: $input) { request { id } userErrors { message path } } }",
    { input: { clientId, title: s.title } },
  );
  const err = userErrorText(r.requestCreate.userErrors);
  if (err || !r.requestCreate.request) throw new ProviderError(`Jobber refused the request: ${err ?? "no request returned"}`, false);
  return { provider: "jobber", remote_id: r.requestCreate.request.id, remote_customer_id: clientId };
}

// ---------------------------------------------------------------------------
// The job
// ---------------------------------------------------------------------------
/** Runs one crm_push job. Already pushed → "skipped" (safe on retries and duplicates). */
export async function pushLeadToCrm(lead: Lead, provider: CrmProvider): Promise<{ kind: "done" | "skipped"; result: string }> {
  if ((await syncedEvents([lead.id])).some((s) => s.provider === provider)) return { kind: "skipped", result: `already in ${CRM_NAME[provider]}` };
  if (!(await getCredentials(lead.org_id, provider))) return { kind: "skipped", result: `${CRM_NAME[provider]} not connected` };
  const s = summarize(lead, { voicemail: await latestVoicemail(lead.id), link: `${env.baseUrl()}/leads/${lead.id}` });
  const remoteCustomer = await knownRemoteCustomer(lead, provider);
  const synced = provider === "housecallpro" ? await pushHousecallPro(lead.org_id, s, remoteCustomer) : await pushJobber(lead.org_id, s, remoteCustomer);
  await logEvent(lead, "crm_synced", synced, "system");
  return { kind: "done", result: `created in ${CRM_NAME[provider]} (${synced.remote_id})` };
}
