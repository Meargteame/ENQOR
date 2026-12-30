import type { SupabaseClient, User } from "@supabase/supabase-js";

/** Set by the sign-up form, in the account and in that browser. See `trustPassword`. */
export const SIGNUP_COOKIE = "enqor-signup";

/** Confirming and signing in happen on the same click: the older links take a redirect in between. */
const SAME_CLICK_MS = 15_000;

/**
 * Anyone can sign up with someone else's email address and a password of their own. Supabase keeps
 * that first password even if the real owner signs up after, so once the owner confirmed the
 * address, the stranger could sign in too. So the first time an address is confirmed, the password
 * only stands if this browser is the one that chose it. Otherwise it's replaced with one nobody
 * knows (which also signs out every other device), and the owner is asked to choose their own.
 *
 * Returns "ok", "choose" (send them to /set-password) or "failed" (don't let them in).
 */
export async function trustPassword(db: SupabaseClient, user: User | null | undefined, req: Request): Promise<"ok" | "choose" | "failed"> {
  if (!user) return "ok";
  // Both times come from Supabase's clock, so ours being off doesn't matter.
  const signedIn = Date.parse(user.last_sign_in_at ?? "") || Date.now();
  if (!(Math.abs(signedIn - Date.parse(user.email_confirmed_at ?? "")) < SAME_CLICK_MS)) return "ok";
  const mine = new RegExp(`(?:^|;\\s*)${SIGNUP_COOKIE}=([\\w-]+)`).exec(req.headers.get("cookie") ?? "")?.[1];
  if (mine && mine === user.user_metadata?.signup) return "ok";
  // Capital, small letter, number and sign: passes any strength rule set in Supabase.
  const { error } = await db.auth.updateUser({ password: `Aa1!${crypto.randomUUID()}` });
  if (!error) return "choose";
  console.error("couldn't replace an unproven password", error.code ?? error.message);
  await db.auth.signOut();
  return "failed";
}
