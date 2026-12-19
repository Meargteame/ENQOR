import "server-only";
import { captureError } from "@/lib/monitoring";

/**
 * Optional Cloudflare Turnstile check on the public enquiry form (FIX-LIST S-4 follow-up). Off until
 * both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set. When on, every enquiry sent with a form
 * key (not an API key) must carry a token, so website forms that post straight to the API stop
 * working; those businesses should link to or embed the hosted form instead.
 */
export function captchaSiteKey(): string | null {
  return process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY ? process.env.TURNSTILE_SITE_KEY : null;
}

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * True when the captcha is off, or the token checks out. If Cloudflare itself can't be reached the
 * enquiry is let through (rate limits still apply): losing a real customer is worse than one spam lead.
 */
export async function captchaPasses(token: string | null | undefined, ip: string | null): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!captchaSiteKey() || !secret) return true;
  if (!token || token.length > 2048) return false;
  try {
    const res = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token, ...(ip && ip !== "unknown" ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Turnstile siteverify ${res.status}`);
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch (e) {
    await captureError(e, { kind: "server", route: "/api/enquiries:captcha" }).catch(() => {});
    return true;
  }
}
