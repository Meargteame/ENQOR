import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { runDueJobs } from "@/lib/workflows/runner";
import { captureError, configCheck } from "@/lib/monitoring";

export const maxDuration = 60;

/** Runs due jobs. Call every minute (Vercel Cron, Supabase pg_cron, or any scheduler). */
async function handle(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${env.cronSecret()}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  // Runs every minute, so a demo-mode production site raises an ops alert even if nobody checks /api/health.
  await configCheck();
  let processed = 0;
  let failed = 0;
  // Drain the queue for up to ~45s.
  try {
    while (Date.now() - started < 45_000) {
      const r = await runDueJobs(25);
      processed += r.processed;
      failed += r.failed;
      if (r.processed === 0) break;
    }
  } catch (e) {
    await captureError(e, { kind: "cron", route: "/api/cron/run" });
    return NextResponse.json({ error: "runner failed", processed, failed }, { status: 500 });
  }
  return NextResponse.json({ processed, failed, ms: Date.now() - started });
}

export const GET = handle;
export const POST = handle;
