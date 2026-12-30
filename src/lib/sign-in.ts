/**
 * Asks Supabase who is signed in, and tells "nobody" apart from "couldn't find out".
 * Before this, a brief outage or a rate limit at Supabase looked like being signed out, so people were
 * sent to the sign-in page in the middle of their work. Used by the middleware too, so nothing server-only.
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";

type Auth = Pick<SupabaseClient["auth"], "getUser">;
export type SignedIn = { user: User | null; /** The check itself failed, so don't treat them as signed out. */ unsure: boolean };

const RETRY_MS = 250;

export async function whoIsSignedIn(auth: Auth): Promise<SignedIn> {
  for (let again = true; ; again = false) {
    const { data, error } = await auth.getUser().catch((error: unknown) => ({ data: { user: null }, error }));
    if (data.user) return { user: data.user, unsure: false };
    if (!error || !couldNotCheck(error)) return { user: null, unsure: false };
    if (!again) return { user: null, unsure: true };
    await new Promise((r) => setTimeout(r, RETRY_MS));
  }
}

/** Network trouble, too many checks, or Supabase being down. Any other answer means they aren't signed in. */
function couldNotCheck(error: unknown): boolean {
  const { status, name } = (error ?? {}) as { status?: number; name?: string };
  return !status || status === 429 || status >= 500 || name === "AuthRetryableFetchError";
}
