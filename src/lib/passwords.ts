/** Shortest password we accept. Set the same number in Supabase (docs/GO-LIVE.md, step 4). */
export const MIN_PASSWORD = 8;

type AuthProblem = { code?: string; message?: string; status?: number };

const WORDS: Record<string, string> = {
  invalid_credentials:
    "That email and password don’t match. If you’ve only ever signed in with an emailed link, choose “Forgot password?” to set a password.",
  email_not_confirmed: "Confirm your email first: open the link we sent when you created the account.",
  weak_password: `That password is too easy to guess. Use at least ${MIN_PASSWORD} characters, and not a common word.`,
  same_password: "That’s already your password. Choose a different one.",
  email_address_invalid: "That doesn’t look like an email address we can send to. Check the spelling.",
  validation_failed: "Check your email address and password, then try again.",
  over_email_send_rate_limit: "Too many emails were asked for just now. Wait a minute, then try again.",
  over_request_rate_limit: "Too many tries just now. Wait a few minutes, then try again.",
  signup_disabled: "New accounts are closed right now. If your team uses ENQOR, ask them to invite you.",
  otp_disabled: "New accounts are closed right now. If your team uses ENQOR, ask them to invite you.",
  session_not_found: "Your reset link has run out. Go back to sign in and ask for a new one.",
  reauthentication_needed: "For your safety, sign out, choose “Forgot password?” and use the link we send.",
  user_banned: "This account is switched off. Contact ENQOR support.",
};

/** What to tell someone when signing in, signing up or changing a password fails. */
export function authMessage(e: AuthProblem): string {
  if (e.code && WORDS[e.code]) return WORDS[e.code];
  if (e.status === 429) return WORDS.over_request_rate_limit;
  if (!e.status || e.status >= 500) return "We couldn’t reach the sign-in service. Check your connection and try again.";
  return e.message || "Something went wrong. Please try again.";
}
