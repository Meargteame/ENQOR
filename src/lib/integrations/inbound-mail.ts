import "server-only";

export type InboundMail = { from: string; to: string[]; subject: string | null; text: string; html: string | null; messageId: string };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(list) : v && typeof v === "object" ? list((v as { Email?: unknown }).Email) : str(v) ? [String(v)] : []);

/** Resend's webhook only says an email arrived, so its contents are fetched. Throws on failure, so Resend sends it again. */
async function fromResend(id: string): Promise<Record<string, unknown>> {
  const key = process.env.RESEND_INBOUND_API_KEY || process.env.RESEND_API_KEY;
  if (!key) throw new Error("Incoming email: RESEND_INBOUND_API_KEY is missing.");
  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(id)}?html_format=cid`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Incoming email: Resend answered ${res.status}. The key needs full access, not sending only.`);
  return (await res.json()) as Record<string, unknown>;
}

/** One shape for what Resend, Postmark, SendGrid and Mailgun post. Null: nothing usable in it. */
export async function readInboundMail(payload: Record<string, unknown>): Promise<InboundMail | null> {
  let p = payload;
  const data = payload.data as Record<string, unknown> | undefined;
  if (typeof payload.type === "string" && data && typeof data === "object") {
    const id = payload.type === "email.received" ? str(data.email_id) : null;
    if (!id) return null;
    p = { ...data, ...(await fromResend(id)) };
  }
  const pick = (...keys: string[]) => keys.map((k) => str(p[k])).find(Boolean) ?? null;
  let envelope: unknown = null;
  try {
    envelope = (JSON.parse(str(p.envelope) ?? "null") as { to?: unknown } | null)?.to;
  } catch {
    /* not SendGrid's envelope */
  }
  const from = pick("From", "from", "sender");
  const subject = pick("Subject", "subject");
  const text = pick("StrippedTextReply", "stripped-text", "TextBody", "text", "body-plain") ?? "";
  const html = pick("HtmlBody", "html", "body-html");
  if (!from || (!text && !html && !subject)) return null;
  const headerId = pick("headers")?.match(/^Message-ID:\s*(.+)$/im)?.[1]?.trim();
  return {
    from,
    // A forwarded email still says it's for the business; where it was really delivered is in these.
    to: [p.received_for, p.OriginalRecipient, envelope, p.recipient, p.To, p.to, p.ToFull].flatMap(list),
    subject,
    text,
    html,
    messageId: pick("MessageID", "Message-Id", "message_id", "messageId") ?? headerId ?? `email-${Buffer.from(`${from}|${subject}|${text.slice(0, 200)}`).toString("base64url").slice(0, 80)}`,
  };
}
