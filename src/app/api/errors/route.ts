import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";

/**
 * Browser errors (sent by src/components/error-reporter.tsx and the error pages). Same-site only (no
 * CORS headers). Errors that came from the server carry a digest and were already recorded there, so
 * they're skipped. Capped per server so a broken or hostile page can't flood the table.
 */
const MAX_PER_HOUR = 300;
let window = { start: 0, n: 0 };

export async function POST(req: Request) {
  const now = Date.now();
  if (now - window.start >= 3_600_000) window = { start: now, n: 0 };
  if (++window.n > MAX_PER_HOUR) return new NextResponse(null, { status: 204 });

  const raw = await req.text().catch(() => "");
  if (!raw || raw.length > 16_000) return new NextResponse(null, { status: 204 });
  let b: { message?: unknown; stack?: unknown; url?: unknown; digest?: unknown };
  try {
    b = JSON.parse(raw);
  } catch {
    return new NextResponse(null, { status: 204 });
  }
  if (typeof b.message !== "string" || !b.message.trim() || b.digest) return new NextResponse(null, { status: 204 });

  let route: string | null = null;
  try {
    route = typeof b.url === "string" ? new URL(b.url, "http://x").pathname : null;
  } catch {
    route = null;
  }
  const err = new Error(b.message.slice(0, 1000));
  err.stack = typeof b.stack === "string" ? b.stack.slice(0, 6000) : undefined;
  await captureError(err, { kind: "client", route });
  return new NextResponse(null, { status: 204 });
}
