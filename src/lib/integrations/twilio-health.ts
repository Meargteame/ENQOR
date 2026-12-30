import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { env, isProduction, baseUrlProblem } from "@/lib/env";
import { sendEmail } from "@/lib/integrations/email";
import { raiseAlert } from "@/lib/workflows/engine";
import { adNumbers } from "@/lib/ad-sources";
import { getCredentials } from "./credentials";
import { twilioConnectionProblem } from "./twilio-account";

/**
 * Hourly check of every business that connected its own Twilio account. A connection that breaks
 * (token changed, number released, webhooks edited in Twilio) is marked on Integrations → Twilio,
 * raised as an alert in the app, and emailed to the owners and admins, once per breakage.
 */
export async function checkTwilioConnections(): Promise<{ checked: number; broken: number }> {
  const db = adminDb();
  const { data: rows } = await db.from("integration_credentials").select("org_id, status, last_error").eq("provider", "twilio");
  const checkWebhooks = isProduction() && !baseUrlProblem();
  let checked = 0;
  let broken = 0;
  for (const row of (rows ?? []) as Array<{ org_id: string; status: string; last_error: string | null }>) {
    const { data: org } = await db.from("organizations").select("id, name, sms_number").eq("id", row.org_id).maybeSingle();
    const creds = await getCredentials(row.org_id, "twilio").catch(() => null);
    if (!org || !creds?.account_sid || !creds.auth_token) continue;
    let problem: string | null;
    try {
      problem = await twilioConnectionProblem({ sid: creds.account_sid, token: creds.auth_token }, org.sms_number, checkWebhooks, ((await adNumbers(org.id)) ?? []).map((n) => n.phone));
    } catch {
      continue; // Twilio unreachable for a moment: try again next hour rather than cry wolf
    }
    checked += 1;
    await db
      .from("integration_credentials")
      .update({ status: problem ? "failed" : "ok", last_checked_at: new Date().toISOString(), last_error: problem })
      .eq("org_id", row.org_id)
      .eq("provider", "twilio");
    if (!problem) continue;
    broken += 1;
    if (row.status === "failed" && row.last_error === problem) continue; // already told them
    await raiseAlert({ orgId: org.id, severity: "error", kind: "twilio_connection", message: `Twilio: ${problem}` });
    const { data: admins } = await db.from("memberships").select("email, role").eq("org_id", org.id).in("role", ["owner", "admin"]);
    for (const a of (admins ?? []) as Array<{ email: string | null }>) {
      if (!a.email) continue;
      await sendEmail({
        to: a.email,
        subject: `Action needed: ${org.name}'s phone number isn't reaching ENQOR`,
        text: [
          problem,
          "",
          "Until this is fixed, missed calls and texts to your number won't become leads in ENQOR.",
          `Fix it here: ${env.baseUrl()}/integrations/accounts/twilio`,
        ].join("\n"),
      }).catch((e) => console.error("twilio health email failed", e));
    }
  }
  return { checked, broken };
}
