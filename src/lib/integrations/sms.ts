import "server-only";
import twilio from "twilio";
import { env, isProduction, smsConfigProblem } from "@/lib/env";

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

let client: ReturnType<typeof twilio> | null = null;
function twilioClient() {
  if (!client) client = twilio(env.twilioSid(), env.twilioToken());
  return client;
}

export async function sendSms(opts: { to: string; from: string | null; body: string }): Promise<SendResult> {
  // Never pretend to send on the live site. Retryable, so queued texts go out once it's fixed.
  const problem = smsConfigProblem();
  if (problem) throw new ProviderError(`Texting is not set up: ${problem}`, true);
  if (env.smsProvider() === "simulated") {
    return { providerId: `SIM-${crypto.randomUUID()}`, status: "simulated" };
  }
  const messagingServiceSid = env.twilioMessagingServiceSid();
  if (!messagingServiceSid && !opts.from) {
    throw new ProviderError("No SMS number configured for this business", false);
  }
  try {
    const msg = await twilioClient().messages.create({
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
 * whatever SMS_PROVIDER says; skipped only in local demo mode. No auth token = nothing is accepted.
 */
export function verifyTwilioRequest(path: string, signature: string | null, params: Record<string, string>): boolean {
  if (!isProduction() && env.smsProvider() === "simulated") return true;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!signature || !token) return false;
  return twilio.validateRequest(token, signature, `${env.baseUrl()}${path}`, params);
}
