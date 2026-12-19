import "server-only";
import { NextResponse } from "next/server";
import { verifyTwilioRequest } from "@/lib/integrations/sms";
import { webhookMayActFor, type VerifiedBy } from "@/lib/integrations/twilio-account";
import { baseUrlProblem, smsConfigProblem } from "@/lib/env";
import { configCheck } from "@/lib/monitoring";
import { loadOrgByNumber } from "@/lib/workflows/engine";
import type { Organization } from "@/lib/types";

/** A verified Twilio webhook: its fields, plus which account signed it. */
const VERIFIED = new WeakMap<Record<string, string>, VerifiedBy>();

/** Reads a Twilio webhook (form-encoded) and verifies its signature. Anything else is rejected, not a crash. */
export async function readTwilio(req: Request): Promise<Record<string, string> | null> {
  const form = await req.formData().catch(() => null);
  if (!form) return null;
  const params: Record<string, string> = {};
  form.forEach((v, k) => (params[k] = String(v)));
  const url = new URL(req.url);
  const by = await verifyTwilioRequest(url.pathname + url.search, req.headers.get("x-twilio-signature"), params);
  // A rejection caused by our own setup (not a forged request) must reach whoever runs ENQOR.
  if (!by && (smsConfigProblem() || baseUrlProblem())) await configCheck();
  if (!by) return null;
  VERIFIED.set(params, by);
  return params;
}

/** May this verified webhook act for this business? (Its Twilio account must be the one that signed it.) */
export async function twilioMayActFor(p: Record<string, string>, orgId: string): Promise<boolean> {
  return webhookMayActFor(orgId, VERIFIED.get(p));
}

/** The business that owns the called number, if the webhook's account is allowed to act for it. */
export async function orgForTwilio(p: Record<string, string>): Promise<Organization | null> {
  const org = await loadOrgByNumber(p.To);
  if (!org) return null;
  return (await twilioMayActFor(p, org.id)) ? org : null;
}

export function twiml(xml: string) {
  return new NextResponse(xml, { headers: { "Content-Type": "text/xml" } });
}

export const forbidden = () => new NextResponse("Invalid signature", { status: 403 });
