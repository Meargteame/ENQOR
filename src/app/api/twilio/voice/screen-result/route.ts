import { forbidden, readTwilio, twiml, twilioMayActFor } from "@/lib/http/twilio";
import { markAccepted, screenResultTwiml } from "@/lib/workflows/call-screening";

/** The office's key press. 1 = a person accepted: record it and connect the caller. Anything else hangs up. */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const orgId = new URL(req.url).searchParams.get("org");
  if (!orgId || !(await twilioMayActFor(p, orgId))) return forbidden();
  if (p.Digits?.trim() === "1" && p.ParentCallSid) {
    await markAccepted(orgId, p.ParentCallSid, p.From ?? "", p.To ?? "");
  }
  return twiml(screenResultTwiml(p.Digits));
}
