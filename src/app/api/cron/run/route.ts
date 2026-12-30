import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { bearerMatches } from "@/lib/http/secret";
import { runDueJobs } from "@/lib/workflows/runner";
import { sweepUnfinishedCalls } from "@/lib/workflows/engine";
import { captureError, configCheck, emailConfigCheck } from "@/lib/monitoring";
import { checkTwilioConnections } from "@/lib/integrations/twilio-health";
import { checkQuietBusinesses } from "@/lib/workflows/quiet-calls";
import { withinRateLimit } from "@/lib/http/rate-limit";
import { runDueWebhookDeliveries } from "@/lib/integrations/webhooks";
import { sendPlanReminders } from "@/lib/workflows/plans";
import { sendWinbacks } from "@/lib/workflows/winback";
import { runSalesDigest } from "@/lib/sales/digest";
import { advanceOpenSetups } from "@/lib/onboarding/provision";

export const maxDuration = 60;

/** Runs due jobs. Call every minute (Vercel Cron, Supabase pg_cron, or any scheduler). */
async function handle(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), env.cronSecret())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  // Runs every minute, so a demo-mode production site raises an ops alert even if nobody checks /api/health.
  await configCheck();
  await emailConfigCheck();
  let processed = 0;
  let failed = 0;
  // Calls whose end never reached us become missed calls (FIX-LIST B-11). Before the queue runs, so
  // their text-backs go out in this same run.
  const sweptCalls = await sweepUnfinishedCalls().catch(async (e) => {
    await captureError(e, { kind: "cron", route: "/api/cron/run:calls" });
    return 0;
  });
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
  // New clients' phone lines: carry on where the last run stopped, or check whether carriers have answered.
  const setups = await advanceOpenSetups().catch(async (e) => {
    await captureError(e, { kind: "cron", route: "/api/cron/run:setups" });
    return 0;
  });
  // Outgoing webhooks: send new deliveries and retry failed ones whose backoff is up.
  const webhooks = await runDueWebhookDeliveries().catch(async (e) => {
    await captureError(e, { kind: "cron", route: "/api/cron/run:webhooks" });
    return null;
  });
  // Tune-up reminders to customers on a plan, then offers to past ones.
  const reminders = await sendPlanReminders(started + 48_000).catch(async (e) => {
    await captureError(e, { kind: "cron", route: "/api/cron/run:plans" });
    return null;
  });
  // Win-back texts to past customers. After the queue: replies to people waiting come first.
  const winbacks = await sendWinbacks(started + 50_000).catch(async (e) => {
    await captureError(e, { kind: "cron", route: "/api/cron/run:winback" });
    return null;
  });
  // Once an hour: is every business's own Twilio connection still pointing here?
  let twilio: { checked: number; broken: number } | null = null;
  if (Date.now() - started < 50_000 && (await withinRateLimit("cron:twilio-health", 1, 3600))) {
    twilio = await checkTwilioConnections().catch(async (e) => {
      await captureError(e, { kind: "cron", route: "/api/cron/run:twilio" });
      return null;
    });
  }
  // Once an hour: has a live business stopped getting calls (forwarding dropped)?
  let quiet: { checked: number; quiet: number } | null = null;
  if (Date.now() - started < 50_000 && (await withinRateLimit("cron:quiet-calls", 1, 3600))) {
    quiet = await checkQuietBusinesses().catch(async (e) => {
      await captureError(e, { kind: "cron", route: "/api/cron/run:quiet-calls" });
      return null;
    });
  }
  // Operator sales CRM: the once-a-day morning email (no-op until its hour, then once).
  const salesDigest = await runSalesDigest().catch(async (e) => {
    await captureError(e, { kind: "cron", route: "/api/cron/run:sales-digest" });
    return null;
  });
  return NextResponse.json({ processed, failed, sweptCalls, webhooks, setups, reminders, winbacks, twilio, quiet, salesDigest, ms: Date.now() - started });
}

export const GET = handle;
export const POST = handle;
