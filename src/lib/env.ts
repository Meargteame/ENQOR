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
  twilioMessagingServiceSid: () => process.env.TWILIO_MESSAGING_SERVICE_SID || undefined,
  resendKey: () => required("RESEND_API_KEY"),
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
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) {
    return "SMS_PROVIDER is twilio but TWILIO_ACCOUNT_SID or TWILIO_AUTH_TOKEN is missing.";
  }
  return null;
}

/** Demo mode: never in production, whatever SMS_PROVIDER says. */
export const isSimulated = () => !isProduction() && env.smsProvider() === "simulated";
