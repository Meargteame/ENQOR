function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export const env = {
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: () => required("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  supabaseServiceKey: () => required("SUPABASE_SERVICE_ROLE_KEY"),
  baseUrl: () => (process.env.PUBLIC_BASE_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  cronSecret: () => required("CRON_SECRET"),
  smsProvider: () => (process.env.SMS_PROVIDER ?? "simulated") as "simulated" | "twilio",
  emailProvider: () => (process.env.EMAIL_PROVIDER ?? "simulated") as "simulated" | "resend",
  twilioSid: () => required("TWILIO_ACCOUNT_SID"),
  twilioToken: () => required("TWILIO_AUTH_TOKEN"),
  /** Backup call address for numbers with none of their own in Settings → Calls. Must not be hosted by ENQOR. */
  voiceBackupUrl: () => process.env.VOICE_BACKUP_URL || undefined,
  twilioMessagingServiceSid: () => process.env.TWILIO_MESSAGING_SERVICE_SID || undefined,
  resendKey: () => required("RESEND_API_KEY"),
  /** Signs phone alerts. Both or nothing: without them the feature is hidden. */
  vapid: () => {
    const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
    return publicKey && privateKey ? { publicKey, privateKey } : null;
  },
  defaultEmailFrom: () => process.env.DEFAULT_EMAIL_FROM ?? "ENQOR <alerts@example.com>",
};

/**
 * True on the live site. Vercel says so directly (VERCEL_ENV, when system variables are exposed);
 * otherwise a production build serving a public https address counts. Local production builds
 * (`next start` on http://localhost) are not production, so demo mode keeps working there.
 */
export function isProduction(): boolean {
  if (process.env.VERCEL_ENV) return process.env.VERCEL_ENV === "production";
  if (process.env.NODE_ENV !== "production") return false;
  const base = process.env.PUBLIC_BASE_URL ?? "";
  return /^https:\/\//i.test(base) && !/\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(base);
}

/**
 * In production, why texting isn't really live (null when it is). Demo mode in production means
 * no texts reach customers and Twilio webhooks would be unauthenticated, so this must be loud.
 */
export function smsConfigProblem(): string | null {
  if (!isProduction()) return null;
  const provider = process.env.SMS_PROVIDER;
  if (!provider) return "SMS_PROVIDER is not set, so texting would run in demo mode. Set SMS_PROVIDER=twilio.";
  if (provider !== "twilio") return `SMS_PROVIDER is "${provider}", so texting would run in demo mode. Set SMS_PROVIDER=twilio.`;
  // TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN are optional now: each business connects its own Twilio
  // account (Integrations → Twilio); the env account is only a fallback for businesses that haven't.
  if (Boolean(process.env.TWILIO_ACCOUNT_SID) !== Boolean(process.env.TWILIO_AUTH_TOKEN)) {
    return "Only one of TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN is set. Set both, or neither (each business connects its own Twilio).";
  }
  return null;
}

/**
 * In production, why PUBLIC_BASE_URL is wrong (null when it's fine). Twilio signs each webhook with
 * the exact address it called, so a missing or wrong base URL makes every call and text fail the
 * signature check, silently (FIX-LIST M-2).
 */
export function baseUrlProblem(): string | null {
  if (!isProduction()) return null;
  const base = process.env.PUBLIC_BASE_URL;
  if (!base) return "PUBLIC_BASE_URL is not set, so every Twilio call and text is rejected. Set it to https://www.enqor.site.";
  if (!/^https:\/\//i.test(base)) return `PUBLIC_BASE_URL is "${base}". It must start with https://, or Twilio requests are rejected.`;
  if (/\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(base)) return `PUBLIC_BASE_URL is "${base}", a local address. Twilio requests are rejected.`;
  return null;
}

/**
 * In production, why email isn't really live (null when it is): customer emails, staff alerts,
 * invites and the ops alerts themselves would go nowhere (FIX-LIST M-1).
 */
export function emailConfigProblem(): string | null {
  if (!isProduction()) return null;
  const provider = process.env.EMAIL_PROVIDER;
  if (provider !== "resend") {
    return `EMAIL_PROVIDER is ${provider ? `"${provider}"` : "not set"}, so emails run in demo mode and nobody receives them. Set EMAIL_PROVIDER=resend.`;
  }
  if (!process.env.RESEND_API_KEY) return "EMAIL_PROVIDER is resend but RESEND_API_KEY is missing.";
  const from = process.env.DEFAULT_EMAIL_FROM;
  if (!from || /@example\.(com|org|net)\b/i.test(from)) {
    return "DEFAULT_EMAIL_FROM is not set to an address on a domain verified in Resend (e.g. ENQOR <alerts@enqor.site>), so Resend rejects every email.";
  }
  if (!process.env.OPS_ALERT_EMAIL && !process.env.OPS_ALERT_WEBHOOK) {
    return "Neither OPS_ALERT_EMAIL nor OPS_ALERT_WEBHOOK is set, so nobody is told when something breaks.";
  }
  return null;
}

/** Demo mode: never in production, whatever SMS_PROVIDER says. */
export const isSimulated = () => !isProduction() && env.smsProvider() === "simulated";

/**
 * Demo mode lets webhooks in without a signature, so the demo tools can fake calls and texts. On a
 * Vercel preview that usually shares the production database, that would let anyone forge calls and
 * texts into real businesses (FIX-LIST L-5), so deployed previews refuse unsigned webhooks unless
 * ALLOW_UNSIGNED_WEBHOOKS=true is set, which should only be done with a separate Supabase project.
 */
export const acceptsUnsignedWebhooks = () =>
  isSimulated() && (!process.env.VERCEL_ENV || process.env.ALLOW_UNSIGNED_WEBHOOKS === "true");
