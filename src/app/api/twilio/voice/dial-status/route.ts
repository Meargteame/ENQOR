import twilio from "twilio";
import { after } from "next/server";
import { forbidden, readTwilio, twiml } from "@/lib/http/twilio";
import { loadOrgByNumber, recordMissedCall } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { adminDb } from "@/lib/supabase/admin";
import { normalizePhone } from "@/lib/workflows/rules";

/** Called by Twilio when the forwarded call ends: answered, or missed. */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const vr = new twilio.twiml.VoiceResponse();
  const org = await loadOrgByNumber(p.To);
  if (!org) {
    vr.hangup();
    return twiml(vr.toString());
  }
  const status = p.DialCallStatus ?? "unknown";
  if (status === "completed") {
    await adminDb()
      .from("calls")
      .upsert(
        {
          org_id: org.id,
          call_sid: p.CallSid,
          from_number: normalizePhone(p.From) ?? p.From,
          to_number: p.To,
          dial_status: status,
          duration_s: Number(p.DialCallDuration ?? 0),
          missed: false,
        },
        { onConflict: "call_sid", ignoreDuplicates: true },
      );
    vr.hangup();
    return twiml(vr.toString());
  }
  await recordMissedCall(org, { callSid: p.CallSid, from: p.From, to: p.To, dialStatus: status });
  after(() => runDueJobs().catch(console.error));
  vr.say(`Sorry we missed your call. ${org.name} will text you right away and call you back as soon as possible.`);
  vr.hangup();
  return twiml(vr.toString());
}
