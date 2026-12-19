/**
 * An error meant for the person using the app ("Pick a day", "Only owners and admins can do this").
 * Error monitoring ignores these: they're answers, not bugs.
 *
 * In production, Next.js hides the message of any error thrown during a server action or render and
 * only passes on its `digest`. It keeps a digest the error already has, so the message travels in
 * the digest (prefixed) and the error screen shows it. Other errors keep Next's opaque digest.
 */
const USER_DIGEST_PREFIX = "enqor-user:";

export class UserError extends Error {
  readonly expected = true;
  readonly digest: string;
  constructor(message: string) {
    super(message);
    this.name = "UserError";
    this.digest = USER_DIGEST_PREFIX + encodeURIComponent(message);
  }
}

export const isUserError = (e: unknown): boolean =>
  e instanceof UserError || (typeof e === "object" && e !== null && (e as { expected?: unknown }).expected === true);

/** The message of a UserError that reached the browser, or null for any other error. */
export function userMessageFromDigest(digest: string | undefined | null): string | null {
  if (!digest?.startsWith(USER_DIGEST_PREFIX)) return null;
  try {
    return decodeURIComponent(digest.slice(USER_DIGEST_PREFIX.length));
  } catch {
    return null;
  }
}
