import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { sendEmail } from "@/lib/integrations/email";
import { OFFER } from "@/lib/offer";
import { UserError } from "@/lib/errors";
import * as sales from "@/lib/sales/data";
import type { Operator } from "@/lib/ops";

/**
 * "First payment received" on a company's CRM page: one press opens the client's ENQOR account, makes
 * them an admin of it, records the payment date (which lets the phone setup spend) and emails them the
 * form. Pressing it again only repeats what's missing.
 */
export async function openClientSetup(companyId: string, paidOn: string, op: Operator, createOrg: (name: string) => Promise<string>): Promise<{ emailed: boolean }> {
  const c = await sales.getCompany(companyId);
  if (!c) throw new UserError("Unknown company.");
  if (!c.email) throw new UserError("Add the client's email under Details first. Their setup form is sent there.");

  let orgId = c.org_id;
  if (!orgId) {
    orgId = await createOrg(c.name);
    // Linked straight away, so a second press can't open a second account.
    await sales.updateCompany(c.id, { org_id: orgId });
  }
  await addClientAdmin(orgId, c.email, c.owner_name, op.id);
  await sales.updateCompany(c.id, {
    paid_since: c.paid_since ?? paidOn,
    price: c.price ?? OFFER.monthly,
    ...(c.stage === "paying" ? {} : { stage: "pilot" as const, next_date: null }),
  });
  await sales.logActivity(c.id, "setup", `First payment received ${c.paid_since ?? paidOn}. Setup form sent to ${c.email}.`, op.email);
  const first = c.owner_name?.trim().split(/\s+/)[0];
  try {
    await sendEmail({
      to: c.email,
      replyTo: op.email,
      subject: `Your ENQOR setup form for ${c.name}`,
      text: [
        `Hi${first ? ` ${first}` : ""},`,
        "",
        `Thank you, your first payment is in. There's one form to fill in for ${c.name}. It takes about 5 minutes, and we do the rest.`,
        "",
        "Have your IRS letter with your EIN next to you. US phone carriers check those details before they let a business text.",
        "",
        "Open this page and ask for a sign-in link with this email address. Your form is under Setup:",
        `${env.baseUrl()}/login?mode=link&email=${encodeURIComponent(c.email)}`,
        "",
        "After that you turn on forwarding on your business phone, which takes about a minute. We'll send you the exact steps.",
        "",
        "Questions? Just reply. A person answers within one hour, day or night.",
        "",
        "ENQOR",
      ].join("\n"),
    });
    return { emailed: true };
  } catch {
    return { emailed: false };
  }
}

/** Adds the client to their own account. Someone who already uses ENQOR is asked first, as in Settings → Team. */
async function addClientAdmin(orgId: string, email: string, fullName: string | null, invitedBy: string) {
  const db = adminDb();
  const { data: found } = await db.rpc("auth_user_id_by_email", { p_email: email });
  const existing = (found as string | null) ?? null;
  if (existing) {
    const { data: member } = await db.from("memberships").select("user_id").eq("org_id", orgId).eq("user_id", existing).maybeSingle();
    if (member) return;
    const { error } = await db.from("invitations").upsert({ org_id: orgId, email, role: "admin", full_name: fullName, invited_by: invitedBy }, { onConflict: "org_id,email" });
    if (error) throw new Error(`Couldn't invite ${email}: ${error.message}`);
    return;
  }
  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
  if (error || !data.user) throw new Error(error?.message ?? "Couldn't create the client's account.");
  const { error: added } = await db.from("memberships").upsert({ org_id: orgId, user_id: data.user.id, role: "admin", email, full_name: fullName }, { onConflict: "org_id,user_id" });
  if (added) throw new Error(`Couldn't add ${email}: ${added.message}`);
}
