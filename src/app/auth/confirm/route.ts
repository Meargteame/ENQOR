import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { userDb } from "@/lib/supabase/server";

const TYPES = new Set<EmailOtpType>(["email", "magiclink", "signup", "invite", "recovery", "email_change"]);

/**
 * Sign-in links that work in any browser or device. The Supabase email templates link here with a
 * one-time token_hash (see docs/GO-LIVE.md, "Sign-in email templates"):
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email
 * Unlike /auth/callback (PKCE code), nothing has to be stored in the browser that asked for the
 * link, so opening the email on a phone, in another browser or after a restart still signs you in.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const to = (path: string) => NextResponse.redirect(new URL(path, url.origin));
  if (!tokenHash || !type || !TYPES.has(type)) return to("/login?link=failed");
  const db = await userDb();
  const { error } = await db.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) {
    // Already signed in (e.g. the link was clicked twice): just go in.
    const { data } = await db.auth.getUser();
    if (data.user) return to("/leads");
    console.warn("sign-in link rejected", error.code ?? error.message);
    return to(error.code === "otp_expired" ? "/login?link=expired" : "/login?link=failed");
  }
  return to("/leads");
}
