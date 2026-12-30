import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { acceptsUnsignedWebhooks } from "@/lib/env";
import { readInboundMail } from "@/lib/integrations/inbound-mail";
import { handleInboundEmail, loadOrgByKey } from "@/lib/workflows/engine";
import { handleLeadMail, mailboxFor } from "@/lib/workflows/lead-mail";
import { runDueJobs } from "@/lib/workflows/runner";

/**
 * Inbound email webhook: point your email provider's inbound route here.
 *   POST /api/email/inbound?token=<INBOUND_EMAIL_SECRET>[&key=<business key>]
 * - Email to leads-<token>@<INBOUND_EMAIL_DOMAIN> is a lead from Angi, Yelp and so on (see lead-mail.ts).
 * - With ?key=, anything else is a customer writing to that business.
 * Accepts Resend (email.received), Postmark, SendGrid Inbound Parse and Mailgun, or plain JSON
 * { from, to, subject, text, html, message_id }.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  if (!authorised(url.searchParams.get("token"))) return new Response("Forbidden", { status: 403 });
  const payload = await readPayload(req);
  if (!payload) return new Response("Unreadable email", { status: 400 });

  const key = url.searchParams.get("key");
  const org = key ? await loadOrgByKey(key) : null;
  if (key && !org) return new Response("Unknown business", { status: 404 });

  const mail = await readInboundMail(payload);
  if (!mail) return new Response("Missing sender or body", { status: 400 });

  const box = await mailboxFor(mail.to);
  if (box && (!org || org.id === box.org_id)) {
    const res = await handleLeadMail(box, mail);
    after(() => runDueJobs().catch(console.error));
    return Response.json({ ok: true, lead: res.lead?.id ?? null, duplicate: res.duplicate, outcome: res.outcome });
  }
  // Nobody here has that address. Say so with a 200, or the provider would keep sending it for days.
  if (!org) return Response.json({ ok: true, ignored: "unknown address" });

  if (!mail.text.trim() && !mail.subject) return new Response("Missing sender or body", { status: 400 });
  const res = await handleInboundEmail(org, { from: mail.from, to: mail.to[0] ?? null, subject: mail.subject, text: mail.text, messageId: mail.messageId });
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
    if (type.includes("application/json")) {
      const body: unknown = await req.json();
      return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
    }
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
