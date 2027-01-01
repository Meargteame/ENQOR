import { randomBytes } from "node:crypto";
import { hasFeature } from "@/lib/plan-gates";
import { NextResponse } from "next/server";
import { requireMember } from "@/lib/auth";
import { env } from "@/lib/env";
import { JOBBER_AUTHORIZE, JOBBER_STATE_COOKIE as STATE_COOKIE, jobberConfigured, jobberRedirectUri } from "@/lib/integrations/crm";

/**
 * "Connect with Jobber": sends an owner/admin to Jobber's sign-in to allow ENQOR access. A one-time
 * state (cookie) ties Jobber's answer to this person and this business (no CSRF, no mix-ups).
 */
export async function GET() {
  const back = (q: string) => NextResponse.redirect(`${env.baseUrl()}/integrations/accounts/jobber?${q}`);
  let ctx;
  try {
    ctx = await requireMember({ admin: true });
  } catch {
    return back("jobber=admins-only");
  }
  if (!hasFeature(ctx.org, "fieldCrm")) return back("jobber=plan");
  if (!jobberConfigured()) return back("jobber=not-available");
  const state = randomBytes(24).toString("base64url");
  const url = new URL(JOBBER_AUTHORIZE);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", process.env.JOBBER_CLIENT_ID!);
  url.searchParams.set("redirect_uri", jobberRedirectUri());
  url.searchParams.set("state", state);
  const res = NextResponse.redirect(url.toString());
  res.cookies.set(STATE_COOKIE, `${state}.${ctx.org.id}`, {
    httpOnly: true,
    secure: env.baseUrl().startsWith("https://"),
    sameSite: "lax",
    maxAge: 600,
    path: "/integrations/jobber",
  });
  return res;
}
