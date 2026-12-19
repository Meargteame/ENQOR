import { NextResponse } from "next/server";
import { userDb } from "@/lib/supabase/server";

/**
 * Older-style sign-in links (PKCE ?code=). These only work in the browser that asked for the link,
 * because the code is checked against a secret saved there. /auth/confirm is the robust route the
 * email templates should use; this one stays for links already sent and as a fallback.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const to = (path: string) => NextResponse.redirect(new URL(path, url.origin));
  const code = url.searchParams.get("code");
  const db = await userDb();
  // Supabase puts link problems (expired, already used) in the query string.
  const linkError = url.searchParams.get("error_code") ?? url.searchParams.get("error");
  if (!code || linkError) {
    if ((await db.auth.getUser()).data.user) return to("/leads");
    console.warn("sign-in link rejected by Supabase", linkError ?? "no code");
    return to(linkError === "otp_expired" ? "/login?link=expired" : "/login?link=failed");
  }
  const { error } = await db.auth.exchangeCodeForSession(code);
  if (error) {
    // Clicked twice, or a second tab already finished signing in: just go in.
    if ((await db.auth.getUser()).data.user) return to("/leads");
    console.warn("sign-in code exchange failed", error.code ?? error.message);
    // The secret saved in the asking browser is missing: opened on another device or browser.
    const otherBrowser = /verifier/i.test(`${error.code ?? ""} ${error.message}`);
    return to(otherBrowser ? "/login?link=browser" : "/login?link=failed");
  }
  return to("/leads");
}
