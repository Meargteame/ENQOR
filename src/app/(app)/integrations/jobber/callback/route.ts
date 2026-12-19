import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireMember } from "@/lib/auth";
import { env } from "@/lib/env";
import { actorOf, logAudit } from "@/lib/audit";
import { testCredentials } from "@/lib/integrations/credentials";
import { JOBBER_STATE_COOKIE as STATE_COOKIE, jobberConfigured, jobberTokens } from "@/lib/integrations/crm";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Jobber sends the admin back here after "Allow access": check the state, swap the code for tokens. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (q: string) => {
    const res = NextResponse.redirect(`${env.baseUrl()}/integrations/accounts/jobber?${q}`);
    res.cookies.set(STATE_COOKIE, "", { path: "/integrations/jobber", maxAge: 0 });
    return res;
  };
  if (!jobberConfigured()) return back("jobber=not-available");
  if (url.searchParams.get("error")) return back("jobber=declined");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state") ?? "";
  const [expected, orgId] = ((await cookies()).get(STATE_COOKIE)?.value ?? "").split(".");
  if (!code || !expected || !same(state, expected)) return back("jobber=expired");
  let ctx;
  try {
    ctx = await requireMember({ admin: true });
  } catch {
    return back("jobber=admins-only");
  }
  // The business that started the connection must still be the one selected.
  if (ctx.org.id !== orgId) return back("jobber=switched");
  try {
    await jobberTokens(orgId, { code }, ctx.user.id);
  } catch (e) {
    console.warn("jobber connect failed", e instanceof Error ? e.message : e);
    return back("jobber=failed");
  }
  await testCredentials(orgId, "jobber").catch(() => undefined);
  await logAudit({ orgId, actor: actorOf(ctx.user, ctx.membership), action: "settings.changed", targetType: "organization", targetId: orgId, summary: "Connected Jobber" });
  return back("jobber=connected");
}
