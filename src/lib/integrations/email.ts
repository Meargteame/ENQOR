import "server-only";
import { env } from "@/lib/env";
import { ProviderError, type SendResult } from "./sms";

export async function sendEmail(opts: {
  to: string;
  from?: string | null;
  replyTo?: string | null;
  subject: string;
  text: string;
}): Promise<SendResult> {
  if (env.emailProvider() === "simulated") {
    return { providerId: `SIM-${crypto.randomUUID()}`, status: "simulated" };
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.resendKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: opts.from || env.defaultEmailFrom(),
      to: [opts.to],
      subject: opts.subject,
      text: opts.text,
      ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new ProviderError(`Resend ${res.status}: ${detail.slice(0, 200)}`, res.status >= 500 || res.status === 429);
  }
  const data = (await res.json()) as { id?: string };
  return { providerId: data.id ?? null, status: "sent" };
}
