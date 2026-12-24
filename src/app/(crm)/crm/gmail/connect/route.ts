import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireOperator } from "@/lib/ops";
import { STATE_COOKIE, consentUrl, cookieOptions, gmailReady } from "@/lib/sales/gmail";

export const dynamic = "force-dynamic";

/** Sends the operator to Google's own page to allow sending. */
export async function GET() {
  await requireOperator();
  if (!gmailReady()) redirect("/crm/today/emails");
  const state = randomBytes(24).toString("base64url");
  (await cookies()).set(STATE_COOKIE, state, cookieOptions(600));
  redirect(consentUrl(state));
}
