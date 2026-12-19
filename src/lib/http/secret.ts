import { createHash, timingSafeEqual } from "node:crypto";

/**
 * True when the Authorization header is "Bearer <secret>". Compared in constant time, so the response
 * time doesn't reveal how much of a guess was right (FIX-LIST L-7). No secret = never matches.
 */
export function bearerMatches(header: string | null, secret: string | null | undefined): boolean {
  if (!secret || !header) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}
