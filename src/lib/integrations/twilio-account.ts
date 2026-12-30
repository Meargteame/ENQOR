import "server-only";
import twilio from "twilio";
import { resolveSettings, type OrgSettings } from "@/lib/settings";
import { adminDb } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { adNumbers, orgIdForAdNumber } from "@/lib/ad-sources";
import { getCredentials } from "./credentials";

/**
 * Bring your own Twilio (docs/BACKLOG.md §1): each business connects its own Twilio account and
 * number. ENQOR sends with that account and checks its webhooks with that account's token.
 * A business that hasn't connected one falls back to the platform account in the env vars
 * (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN), if those are set.
 */

export type TwilioAccount = { sid: string; token: string; messagingServiceSid?: string; own: boolean };

/** "platform" = the env account; an AC… sid = a business's own account; "demo" = unsigned demo request. */
export type VerifiedBy = "platform" | "demo" | string;

export async function twilioAccountFor(orgId: string): Promise<TwilioAccount | null> {
  const own = await getCredentials(orgId, "twilio").catch(() => null);
  if (own?.account_sid && own.auth_token) {
    return { sid: own.account_sid, token: own.auth_token, messagingServiceSid: own.messaging_service_sid || undefined, own: true };
  }
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  return sid && token ? { sid, token, messagingServiceSid: env.twilioMessagingServiceSid(), own: false } : null;
}

/** Businesses that connected this Twilio account themselves (an agency may connect one account to several). */
async function orgsWithOwnAccount(accountSid: string): Promise<string[]> {
  const { data, error } = await adminDb().from("integration_credentials").select("org_id, hints").eq("provider", "twilio");
  if (error) throw new Error(`Could not look up Twilio accounts: ${error.message}`);
  return ((data ?? []) as Array<{ org_id: string; hints: Record<string, string> | null }>)
    .filter((r) => r.hints?.account_sid === accountSid)
    .map((r) => r.org_id);
}

/**
 * The tokens a webhook claiming to come from this Account SID may be signed with: the business's
 * own token when a business connected that account, else the platform token.
 */
export async function tokensForAccount(accountSid: string | undefined): Promise<Array<{ token: string; by: VerifiedBy }>> {
  const out: Array<{ token: string; by: VerifiedBy }> = [];
  if (accountSid && /^AC[0-9a-fA-F]{32}$/.test(accountSid)) {
    for (const orgId of await orgsWithOwnAccount(accountSid)) {
      const c = await getCredentials(orgId, "twilio").catch(() => null);
      if (c?.account_sid === accountSid && c.auth_token && !out.some((t) => t.token === c.auth_token)) out.push({ token: c.auth_token, by: accountSid });
    }
  }
  const platform = process.env.TWILIO_AUTH_TOKEN;
  const platformSid = process.env.TWILIO_ACCOUNT_SID;
  if (platform && (!accountSid || !platformSid || accountSid === platformSid)) out.push({ token: platform, by: "platform" });
  return out;
}

/**
 * A verified webhook may only act for a business on the account that signed it, so one business's
 * Twilio account can't post calls or texts into another business.
 */
export async function webhookMayActFor(orgId: string, verifiedBy: VerifiedBy | undefined): Promise<boolean> {
  if (verifiedBy === "demo") return true;
  if (!verifiedBy) return false;
  // If this can't be read, fail: answering "not configured" would stop Twilio using the number's backup.
  const own = await getCredentials(orgId, "twilio");
  if (own?.account_sid) return verifiedBy === own.account_sid;
  return verifiedBy === "platform";
}

// ---------------------------------------------------------------------------
// One-step connect: list the account's numbers and point one at ENQOR.
// ---------------------------------------------------------------------------
export type TwilioNumber = { sid: string; phone: string; name: string; voiceUrl: string | null; smsUrl: string | null };

const API = "https://api.twilio.com/2010-04-01";
const auth = (a: { sid: string; token: string }) => "Basic " + Buffer.from(`${a.sid}:${a.token}`).toString("base64");

async function twilioApi(a: { sid: string; token: string }, path: string, form?: Record<string, string>) {
  const res = await fetch(`${API}/Accounts/${encodeURIComponent(a.sid)}${path}`, {
    method: form ? "POST" : "GET",
    headers: { authorization: auth(a), ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 || res.status === 403) throw new Error("Twilio rejected the Account SID or auth token. Copy both again from the Twilio Console home page.");
  if (!res.ok) throw new Error(`Twilio answered HTTP ${res.status}${json.message ? `: ${json.message}` : ""}.`);
  return json;
}

export async function listNumbers(a: { sid: string; token: string }): Promise<TwilioNumber[]> {
  const json = await twilioApi(a, "/IncomingPhoneNumbers.json?PageSize=100");
  const rows = (json.incoming_phone_numbers ?? []) as Array<Record<string, string | null>>;
  return rows.map((n) => ({ sid: n.sid!, phone: n.phone_number!, name: n.friendly_name ?? n.phone_number!, voiceUrl: n.voice_url ?? null, smsUrl: n.sms_url ?? null }));
}

export const webhookUrls = () => ({ voice: `${env.baseUrl()}/api/twilio/voice`, sms: `${env.baseUrl()}/api/twilio/sms` });

/**
 * What Twilio should do with calls when ENQOR can't be reached (Twilio's "Primary handler fails").
 * Null when none is set. ENQOR can't host this itself: it would be down at the same moment.
 */
export function backupUrlFor(settings: Partial<OrgSettings> | null | undefined): string | null {
  return resolveSettings(settings).calls.backupUrl ?? env.voiceBackupUrl() ?? null;
}

/** Checks a backup address someone typed. Returns what's wrong, or null when it's fine. */
export function backupUrlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "The backup address should be a full https:// address.";
  }
  if (u.protocol !== "https:") return "The backup address must start with https://.";
  const host = (h: string) => h.toLowerCase().replace(/^www\./, "");
  if (host(u.hostname) === host(new URL(env.baseUrl()).hostname)) return "The backup address can't be on ENQOR: if ENQOR is down, so is the backup. Use a TwiML Bin in Twilio.";
  return null;
}

/**
 * Ready to paste into a TwiML Bin: ring a person, then ask the caller to try again. In forwarded mode
 * it rings the mobile, never the office, which would forward the call straight back.
 */
export function backupTwiml(o: { name: string; mode: "ring_office" | "forwarded"; officePhone: string | null; mobile: string | null }): string {
  const vr = new twilio.twiml.VoiceResponse();
  const ring = o.mode === "forwarded" ? o.mobile : o.officePhone ?? o.mobile;
  if (ring) vr.dial({ timeout: 25 }, ring);
  vr.say(`Sorry, ${o.name} can't take your call right now. Please call again in a few minutes.`);
  return vr.toString();
}

/**
 * Points the number's "A call comes in" and "A message comes in" at ENQOR, and sets its backup when
 * there is one. With none, whatever backup the number already has in Twilio is left alone.
 */
export async function pointNumberAtEnqor(a: { sid: string; token: string }, numberSid: string, backupUrl: string | null = null): Promise<void> {
  const urls = webhookUrls();
  await twilioApi(a, `/IncomingPhoneNumbers/${encodeURIComponent(numberSid)}.json`, {
    VoiceUrl: urls.voice,
    VoiceMethod: "POST",
    SmsUrl: urls.sms,
    SmsMethod: "POST",
    ...(backupUrl ? { VoiceFallbackUrl: backupUrl, VoiceFallbackMethod: "POST" } : {}),
  });
}

export type ConnectResult =
  | { ok: true; phone: string; webhooksSet: boolean; note?: string }
  | { ok: false; error: string }
  | { ok: false; choose: TwilioNumber[] };

/**
 * The whole setup in one step (BACKLOG §1): with the business's saved Twilio details, find its
 * number, point the number's calls and texts at ENQOR, and make it this business's number.
 * With several numbers on the account, the caller picks one (numberSid) and calls again.
 * Owning the number in your own Twilio account is the proof it's yours, so no operator is needed.
 */
export async function connectTwilioNumber(
  org: { id: string; sms_number: string | null },
  numberSid?: string | null,
  opts: { setWebhooks: boolean } = { setWebhooks: true },
): Promise<ConnectResult> {
  const own = await getCredentials(org.id, "twilio");
  if (!own?.account_sid || !own.auth_token) return { ok: false, error: "Enter your Twilio Account SID and auth token first." };
  const account = { sid: own.account_sid, token: own.auth_token };
  const db = adminDb();
  const mark = (status: "ok" | "failed", err: string | null) =>
    db.from("integration_credentials").update({ status, last_checked_at: new Date().toISOString(), last_error: err }).eq("org_id", org.id).eq("provider", "twilio");

  let numbers: TwilioNumber[];
  try {
    numbers = await listNumbers(account);
  } catch (e) {
    const error = e instanceof Error ? e.message : "Couldn't reach Twilio.";
    await mark("failed", error.slice(0, 300));
    return { ok: false, error };
  }
  if (!numbers.length) {
    const error = "This Twilio account has no phone number yet. In Twilio, go to Phone Numbers → Buy a number, pick a local number, then press Connect again.";
    await mark("failed", error);
    return { ok: false, error };
  }
  const chosen =
    (numberSid && numbers.find((n) => n.sid === numberSid)) ||
    numbers.find((n) => n.phone === org.sms_number) ||
    (numbers.length === 1 ? numbers[0] : null);
  if (!chosen) {
    if (numberSid) return { ok: false, error: "That number isn't on this Twilio account any more. Pick another." };
    await mark("ok", null);
    return { ok: false, choose: numbers };
  }

  const { data: taken } = await db.from("organizations").select("id").eq("sms_number", chosen.phone).neq("id", org.id).maybeSingle();
  if (taken) return { ok: false, error: `${chosen.phone} is already connected to another business on ENQOR. Pick a different number.` };

  const adOrg = await orgIdForAdNumber(chosen.phone);
  if (adOrg) return { ok: false, error: adOrg === org.id ? `${chosen.phone} is one of your ad numbers. Remove it in Ad tracking first, or pick a different number.` : `${chosen.phone} is already connected to another business on ENQOR. Pick a different number.` };

  let webhooksSet = false;
  let note: string | undefined;
  if (opts.setWebhooks) {
    try {
      const { data: saved } = await db.from("organizations").select("settings").eq("id", org.id).maybeSingle();
      await pointNumberAtEnqor(account, chosen.sid, backupUrlFor(saved?.settings as Partial<OrgSettings> | null));
      webhooksSet = true;
    } catch (e) {
      const error = `Couldn't update the number in Twilio: ${e instanceof Error ? e.message : "unknown error"}`;
      await mark("failed", error.slice(0, 300));
      return { ok: false, error };
    }
  } else {
    note = "ENQOR isn't on a public https address here, so the number's webhooks were left as they are.";
  }
  // A first connection starts with texting off: carriers block business texts until the number's
  // A2P registration is approved. The business switches it on in Settings → Calls once it is.
  const patch: Record<string, unknown> = { sms_number: chosen.phone };
  if (!org.sms_number) {
    const { data: cur } = await db.from("organizations").select("settings").eq("id", org.id).maybeSingle();
    const s = ((cur?.settings ?? {}) as Record<string, unknown>);
    patch.settings = { ...s, texting: { live: false } };
  }
  const { error } = await db.from("organizations").update(patch).eq("id", org.id);
  if (error) return { ok: false, error: "Couldn't save the number. Please try again." };
  await mark("ok", null);
  return { ok: true, phone: chosen.phone, webhooksSet, note };
}

/**
 * Sends a changed backup address to the connected number, so Settings and Twilio agree. Nothing to do
 * when the business hasn't connected its own Twilio (Connect sets it then). An empty address clears it.
 */
export async function saveBackupToTwilio(org: { id: string; sms_number: string | null }, backupUrl: string | null): Promise<void> {
  const own = await getCredentials(org.id, "twilio");
  if (!own?.account_sid || !own.auth_token || !org.sms_number) return;
  const account = { sid: own.account_sid, token: own.auth_token };
  const numbers = await listNumbers(account);
  const n = numbers.find((x) => x.phone === org.sms_number);
  if (!n) throw new Error(`${org.sms_number} isn't on this Twilio account any more.`);
  const ads = new Set(((await adNumbers(org.id)) ?? []).map((a) => a.phone));
  for (const x of [n, ...numbers.filter((y) => ads.has(y.phone))]) {
    await twilioApi(account, `/IncomingPhoneNumbers/${encodeURIComponent(x.sid)}.json`, { VoiceFallbackUrl: backupUrl ?? "", VoiceFallbackMethod: "POST" });
  }
}

// ---------------------------------------------------------------------------
// Connection health: if a business's Twilio connection breaks, its calls and texts stop reaching
// ENQOR without anyone noticing. Checked hourly from the cron (see checkTwilioConnections).
// ---------------------------------------------------------------------------

/** What's wrong with this business's Twilio connection, or null when it's fine. Throws on a passing network error. */
export async function twilioConnectionProblem(
  account: { sid: string; token: string },
  smsNumber: string | null,
  checkWebhooks: boolean,
  adPhones: string[] = [],
): Promise<string | null> {
  let numbers: TwilioNumber[];
  try {
    numbers = await listNumbers(account);
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    if (/rejected the Account SID/.test(m)) return "Twilio no longer accepts the saved Account SID and auth token (the token may have been changed). Enter the new auth token and press Reconnect.";
    throw e;
  }
  if (!smsNumber) return "No phone number is connected yet. Press Connect.";
  const n = numbers.find((x) => x.phone === smsNumber);
  if (!n) return `${smsNumber} is no longer on your Twilio account, so calls and texts to it can't reach ENQOR. Press Reconnect to pick your number.`;
  if (checkWebhooks) {
    const urls = webhookUrls();
    if (n.voiceUrl !== urls.voice || n.smsUrl !== urls.sms) {
      return `${smsNumber}'s call or text settings in Twilio were changed and no longer point to ENQOR. Press Reconnect to fix them.`;
    }
  }
  for (const phone of adPhones) {
    const ad = numbers.find((x) => x.phone === phone);
    if (!ad) return `Your ad number ${phone} is no longer on your Twilio account, so its calls can't reach ENQOR. Remove it in Integrations → Ad tracking.`;
    if (checkWebhooks && (ad.voiceUrl !== webhookUrls().voice || ad.smsUrl !== webhookUrls().sms)) {
      return `Your ad number ${phone} no longer points to ENQOR in Twilio. Remove it in Integrations → Ad tracking and add it again.`;
    }
  }
  return null;
}
