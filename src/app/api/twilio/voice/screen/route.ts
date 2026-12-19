import { forbidden, readTwilio, twiml, twilioMayActFor } from "@/lib/http/twilio";
import { screenTwiml } from "@/lib/workflows/call-screening";

/** Runs on the office leg when it picks up, before the caller is connected: the press-1 whisper. */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const orgId = new URL(req.url).searchParams.get("org") ?? "";
  if (!(await twilioMayActFor(p, orgId))) return forbidden();
  return twiml(screenTwiml(orgId));
}
