import { after, NextResponse } from "next/server";
import { forbidden, readTwilio, twilioMayActFor } from "@/lib/http/twilio";
import { runDueJobs } from "@/lib/workflows/runner";
import { adminDb } from "@/lib/supabase/admin";
import { enqueue, raiseAlert } from "@/lib/workflows/engine";
import { planUndelivered } from "@/lib/workflows/plans";
import { winbackUndelivered } from "@/lib/workflows/winback";

/** Delivery receipts for outbound SMS. */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const status = p.MessageStatus;
  // Only the account that sent the message may report on it.
  const { data: msg } = await adminDb().from("messages").select("org_id").eq("provider_id", p.MessageSid ?? "").maybeSingle();
  if (!msg || !(await twilioMayActFor(p, msg.org_id))) return new NextResponse(null, { status: 204 });
  const { data } = await adminDb()
    .from("messages")
    .update({ status, error: p.ErrorCode ? `Twilio ${p.ErrorCode}` : null })
    .eq("provider_id", p.MessageSid)
    .select("org_id, lead_id, audience, to_addr")
    .maybeSingle();
  const bounced = data && (status === "failed" || status === "undelivered");
  // A campaign can hit dozens of landlines: those are counted on its page instead of raising an alert each.
  if (bounced && !data.lead_id && data.audience === "customer" && (await winbackUndelivered(data.org_id, p.MessageSid, p.ErrorCode ? `Twilio ${p.ErrorCode}` : null))) {
    return new NextResponse(null, { status: 204 });
  }
  // A plan reminder still raises the alert: someone who pays for tune-ups needs a call instead.
  if (bounced && !data.lead_id) await planUndelivered(data.org_id, p.MessageSid, p.ErrorCode ? `Twilio ${p.ErrorCode}` : null);
  if (bounced) {
    await raiseAlert({
      orgId: data.org_id,
      leadId: data.lead_id,
      severity: data.audience === "customer" ? "error" : "warning",
      kind: "sms_undelivered",
      message: `SMS to ${data.to_addr} was ${status}${p.ErrorCode ? ` (Twilio error ${p.ErrorCode})` : ""}.`,
    });
    // The team was told "Text-back sent." Landlines and blocked numbers only show up here, minutes
    // later, so tell them the customer got nothing and needs a call.
    if (data.audience === "customer" && data.lead_id) {
      await enqueue({
        orgId: data.org_id,
        leadId: data.lead_id,
        kind: "staff_notify",
        payload: { reason: "undelivered", messageSid: p.MessageSid },
        dedupeKey: `notify:undelivered:${p.MessageSid}`,
      });
      after(() => runDueJobs().catch(console.error));
    }
  }
  return new NextResponse(null, { status: 204 });
}
