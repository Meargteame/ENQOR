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

export const isSimulated = () => env.smsProvider() === "simulated";
