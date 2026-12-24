import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireOperator } from "@/lib/ops";
import { GMAIL_COOKIE, STATE_COOKIE, cookieOptions, finishConnect, seal } from "@/lib/sales/gmail";

export const dynamic = "force-dynamic";
const DAYS = 86_400;

/** Google sends the operator back here after they allow it, or don't. */
export async function GET(req: Request) {
  const op = await requireOperator();
  const q = new URL(req.url).searchParams;
  const jar = await cookies();
  const state = jar.get(STATE_COOKIE)?.value;
  jar.set(STATE_COOKIE, "", cookieOptions(0));
  const code = q.get("code");
  if (!code || !state || q.get("state") !== state) redirect("/crm/today/emails?gmail=refused");
  const r = await finishConnect(code).catch(() => ({ ok: false as const, why: "refused" as const }));
  if (!r.ok) redirect(`/crm/today/emails?gmail=${r.why}`);
  jar.set(GMAIL_COOKIE, seal(r.gmail, op.email), cookieOptions(180 * DAYS));
  redirect("/crm/today/emails");
}
