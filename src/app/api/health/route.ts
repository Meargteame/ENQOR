import { NextResponse } from "next/server";
import { healthReport } from "@/lib/monitoring";
import { bearerMatches } from "@/lib/http/secret";

export const dynamic = "force-dynamic";

/**
 * For an uptime monitor. 200 when everything is fine, 503 when the database is unreachable ("down") or
 * the job runner has stopped / jobs are piling up ("degraded"). Anyone gets the status and which checks
 * passed; details (timings, counts) need `Authorization: Bearer <CRON_SECRET>`.
 */
export async function GET(req: Request) {
  const r = await healthReport().catch((e) => ({
    status: "down" as const,
    checks: { database: { ok: false, detail: e instanceof Error ? e.message : String(e) } },
    at: new Date().toISOString(),
  }));
  const secret = process.env.CRON_SECRET;
  const detailed = bearerMatches(req.headers.get("authorization"), secret);
  const body = detailed
    ? r
    : { status: r.status, checks: Object.fromEntries(Object.entries(r.checks).map(([k, c]) => [k, c.ok])), at: r.at };
  return NextResponse.json(body, { status: r.status === "ok" ? 200 : 503, headers: { "cache-control": "no-store" } });
}
