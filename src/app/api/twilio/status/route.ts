import { NextResponse } from "next/server";
import { forbidden, readTwilio } from "@/lib/http/twilio";
import { adminDb } from "@/lib/supabase/admin";
import { raiseAlert } from "@/lib/workflows/engine";

/** Delivery receipts for outbound SMS. */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const status = p.MessageStatus;
  const { data } = await adminDb()
    .from("messages")
    .update({ status, error: p.ErrorCode ? `Twilio ${p.ErrorCode}` : null })
    .eq("provider_id", p.MessageSid)
    .select("org_id, lead_id, audience, to_addr")
    .maybeSingle();
  if (data && (status === "failed" || status === "undelivered")) {
    await raiseAlert({
      orgId: data.org_id,
      leadId: data.lead_id,
      severity: data.audience === "customer" ? "error" : "warning",
      kind: "sms_undelivered",
      message: `SMS to ${data.to_addr} was ${status}${p.ErrorCode ? ` (Twilio error ${p.ErrorCode})` : ""}.`,
    });
  }
  return new NextResponse(null, { status: 204 });
}
