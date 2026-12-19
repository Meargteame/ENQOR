import "server-only";
import twilio from "twilio";
import { acceptsUnsignedWebhooks, env, smsConfigProblem } from "@/lib/env";
import { isTextableNumber } from "@/lib/workflows/rules";
import { tokensForAccount, twilioAccountFor, type VerifiedBy } from "./twilio-account";

export interface SendResult {
  providerId: string | null;
  status: "sent" | "simulated";
}

export class ProviderError extends Error {
  /** false = retrying won't help (bad number, opted out at carrier level, etc.) */
  constructor(message: string, public retryable: boolean) {
    super(message);
  }
}

// Twilio error codes that will fail again on retry.
const PERMANENT_TWILIO_CODES = new Set([21211, 21214, 21408, 21610, 21612, 21614, 21606, 30003, 30004, 30005, 30006, 30007]);

// One client per Twilio account (each business may bring its own).
const clients = new Map<string, ReturnType<typeof twilio>>();
function twilioClient(sid: string, token: string) {
  const key = `${sid}:${token}`;
  let c = clients.get(key);
  if (!c) clients.set(key, (c = twilio(sid, token)));
  return c;
}

/** orgId picks the business's own Twilio account; without one, the platform account in the env vars is used. */
export async function sendSms(opts: { to: string; from: string | null; body: string; orgId?: string | null }): Promise<SendResult> {
  // Never pretend to send on the live site. Retryable, so queued texts go out once it's fixed.
  const problem = smsConfigProblem();
  if (problem) throw new ProviderError(`Texting is not set up: ${problem}`, true);
  // Every text goes through here, so this one check stops SMS pumping whatever the entry point.
  if (!isTextableNumber(opts.to)) {
    throw new ProviderError("Not sent: ENQOR only texts US and Canadian mobile numbers", false);
  }
  if (env.smsProvider() === "simulated") {
    return { providerId: `SIM-${crypto.randomUUID()}`, status: "simulated" };
  }
  const account = opts.orgId
    ? await twilioAccountFor(opts.orgId)
    : process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
      ? { sid: process.env.TWILIO_ACCOUNT_SID, token: process.env.TWILIO_AUTH_TOKEN, messagingServiceSid: env.twilioMessagingServiceSid(), own: false }
      : null;
  if (!account) throw new ProviderError("Twilio isn't connected for this business yet (Integrations → Twilio).", false);
  const messagingServiceSid = account.messagingServiceSid;
  if (!messagingServiceSid && !opts.from) {
    throw new ProviderError("No SMS number configured for this business", false);
  }
  try {
    const msg = await twilioClient(account.sid, account.token).messages.create({
      to: opts.to,
      body: opts.body,
      ...(messagingServiceSid ? { messagingServiceSid } : { from: opts.from! }),
      statusCallback: `${env.baseUrl()}/api/twilio/status`,
    });
    return { providerId: msg.sid, status: "sent" };
  } catch (err: unknown) {
    const e = err as { code?: number; message?: string; status?: number };
    const permanent = (e.code && PERMANENT_TWILIO_CODES.has(e.code)) || e.status === 400;
    throw new ProviderError(`Twilio ${e.code ?? ""} ${e.message ?? "send failed"}`.trim(), !permanent);
  }
}

/**
 * Verifies the X-Twilio-Signature header so nobody can forge webhook calls. Always on in production,
 * whatever SMS_PROVIDER says; skipped only in local demo mode. The token is the one of the account
 * the request says it's from (AccountSid): a business's own account, or the platform account.
 * Returns which account signed it (see webhookMayActFor), or null when nothing matches.
 */
export async function verifyTwilioRequest(path: string, signature: string | null, params: Record<string, string>): Promise<VerifiedBy | null> {
  if (acceptsUnsignedWebhooks()) return "demo";
  if (!signature) return null;
  for (const { token, by } of await tokensForAccount(params.AccountSid)) {
    if (twilio.validateRequest(token, signature, `${env.baseUrl()}${path}`, params)) return by;
  }
  return null;
}
