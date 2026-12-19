import "server-only";
import { adminDb } from "@/lib/supabase/admin";

/**
 * Counts one hit against `bucket` and says whether it's still within `limit` per window
 * (FIX-LIST S-4). Backed by Postgres so the limit holds across every server instance.
 *
 * Fails open: if the database can't answer, the request goes through. Losing a real customer's
 * enquiry is worse than letting a burst through, and sendSms refuses non-US/Canadian numbers anyway.
 */
export async function withinRateLimit(bucket: string, limit: number, windowSeconds: number): Promise<boolean> {
  try {
    const { data, error } = await adminDb().rpc("hit_rate_limit", {
      p_bucket: bucket,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) {
      console.error("rate limit check failed", error.message);
      return true;
    }
    return data !== false;
  } catch (e) {
    console.error("rate limit check failed", e);
    return true;
  }
}

/** The visitor's IP. On Vercel these headers are set by the platform, not the client. */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || "unknown";
}
