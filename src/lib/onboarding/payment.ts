import "server-only";
import { adminDb } from "@/lib/supabase/admin";

/**
 * Pay first. Nothing that costs ENQOR money (a phone account, a number, a registration) happens before
 * the client's first payment is confirmed. Two things make that true, and only an operator can do either:
 * the business is linked to a company in the CRM, and that company has a "first payment" date.
 * Anyone can sign up at enqor.site, so this is also what stops a stranger from spending ENQOR's money.
 */
export async function firstPaymentConfirmed(orgId: string): Promise<boolean> {
  const { data, error } = await adminDb().from("sales_companies").select("paid_since, stage").eq("org_id", orgId);
  if (error) return false;
  return ((data ?? []) as Array<{ paid_since: string | null; stage: string }>).some((c) => Boolean(c.paid_since) && c.stage !== "lost");
}

/**
 * Where a client pays the first month: a payment link from whatever the owner uses to take US payments
 * (for example a Stripe Payment Link or a hosted invoice). Set PAYMENT_LINK_URL. Null until it's set.
 */
export function paymentLink(): string | null {
  const raw = process.env.PAYMENT_LINK_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}
