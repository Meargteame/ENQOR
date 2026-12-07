import "server-only";
import { NextResponse } from "next/server";
import { verifyTwilioRequest } from "@/lib/integrations/sms";

/** Reads a Twilio webhook (form-encoded) and verifies its signature. Anything else is rejected, not a crash. */
export async function readTwilio(req: Request): Promise<Record<string, string> | null> {
  const form = await req.formData().catch(() => null);
  if (!form) return null;
  const params: Record<string, string> = {};
  form.forEach((v, k) => (params[k] = String(v)));
  const url = new URL(req.url);
  const ok = verifyTwilioRequest(url.pathname + url.search, req.headers.get("x-twilio-signature"), params);
  return ok ? params : null;
}

export function twiml(xml: string) {
  return new NextResponse(xml, { headers: { "Content-Type": "text/xml" } });
}

export const forbidden = () => new NextResponse("Invalid signature", { status: 403 });
