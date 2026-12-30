/** What happens to a call once it's let in: ring the office, ring a mobile, or treat it as already missed. */
import "server-only";
import { after } from "next/server";
import type { Organization } from "@/lib/types";
import { answerMissedCall } from "./ai-answering";
import { forwardTwiml, noteIncomingCall, returnCallPhone, routeIncomingCall } from "./call-screening";
import { runDueJobs } from "./runner";

export type Incoming = { CallSid: string; From: string; To: string; ForwardedFrom?: string };

export async function connectCall(org: Organization, p: Incoming): Promise<string> {
  const route = routeIncomingCall(org, p);
  if (!route.ring || !org.office_phone) {
    const mobile = await returnCallPhone(org, p);
    if (mobile) {
      await noteIncomingCall(org.id, p.CallSid, p.From, p.To);
      return forwardTwiml({ orgId: org.id, officePhone: mobile, from: p.From, enqorNumber: p.To });
    }
    const dialStatus = route.ring ? "no-forwarding" : route.dialStatus;
    const reply = await answerMissedCall(org, { CallSid: p.CallSid, From: p.From, To: p.To }, { dialStatus, opening: dialStatus === "no-forwarding" ? "thanks" : "sorry" });
    after(() => runDueJobs().catch(console.error));
    return reply;
  }
  // Call screening: the office must press 1 for the call to count as answered (see call-screening.ts).
  await noteIncomingCall(org.id, p.CallSid, p.From, p.To);
  return forwardTwiml({ orgId: org.id, officePhone: org.office_phone, from: p.From, enqorNumber: p.To });
}
