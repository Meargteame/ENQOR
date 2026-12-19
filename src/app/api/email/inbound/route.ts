import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { acceptsUnsignedWebhooks } from "@/lib/env";
import { handleInboundEmail, loadOrgByKey } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";

/**
 * Inbound email webhook: point your email provider's inbound route here.
 *   POST /api/email/inbound?key=<business key>&token=<INBOUND_EMAIL_SECRET>
 * Accepts Postmark (JSON: From, To, Subject, TextBody, MessageID), SendGrid Inbound Parse
 * (form: from, to, subject, text, headers) and Mailgun (form: sender/from, recipient, subject,
 * body-plain / stripped-text, Message-Id), or plain JSON { from, to, subject, text, message_id }.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  if (!authorised(url.searchParams.get("token"))) return new Response("Forbidden", { status: 403 });
  const org = await loadOrgByKey(url.searchParams.get("key") ?? "");
  if (!org) return new Response("Unknown business", { status: 404 });

  const p = await readPayload(req);
  if (!p) return new Response("Unreadable email", { status: 400 });
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = p[k];
      if (typeof v === "string" && v.trim()) return v;
    }
    return null;
  };
  const from = pick("From", "from", "sender");
  const text = pick("StrippedTextReply", "stripped-text", "TextBody", "text", "body-plain") ?? "";
  if (!from || (!text.trim() && !pick("Subject", "subject"))) return new Response("Missing sender or body", { status: 400 });
  const messageId =
    pick("MessageID", "Message-Id", "message_id", "messageId") ??
    headerValue(pick("headers"), "Message-ID") ??
    `email-${Buffer.from(`${from}|${pick("Subject", "subject")}|${text.slice(0, 200)}`).toString("base64url").slice(0, 80)}`;

  const res = await handleInboundEmail(org, {
    from,
    to: pick("To", "to", "recipient"),
    subject: pick("Subject", "subject"),
    text,
    messageId,
  });
  after(() => runDueJobs().catch(console.error));
  return Response.json({ ok: true, lead: res.lead?.id ?? null, duplicate: res.duplicate });
}

function authorised(token: string | null) {
  const secret = process.env.INBOUND_EMAIL_SECRET;
  if (!secret) return acceptsUnsignedWebhooks(); // never open in production or on a preview without a secret
  if (!token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readPayload(req: Request): Promise<Record<string, unknown> | null> {
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) return (await req.json()) as Record<string, unknown>;
    const fd = await req.formData();
    const out: Record<string, unknown> = {};
    fd.forEach((v, k) => {
      if (typeof v === "string") out[k] = v;
    });
    return out;
  } catch {
    return null;
  }
}

function headerValue(headers: string | null, name: string) {
  if (!headers) return null;
  const m = headers.match(new RegExp(`^${name}:\\s*(.+)$`, "im"));
  return m ? m[1].trim() : null;
}
