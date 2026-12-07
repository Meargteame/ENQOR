import type { Instrumentation } from "next";

/**
 * Next.js calls this for every uncaught server error: pages, layouts, server actions, API routes.
 * Recorded and alerted by src/lib/monitoring.ts (R.5). The import sits inside the runtime check so the
 * edge build (middleware) drops it; monitoring needs Node.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { captureError } = await import("@/lib/monitoring");
    const digest = typeof err === "object" && err !== null ? ((err as { digest?: string }).digest ?? null) : null;
    await captureError(err, {
      kind: "server",
      route: `${context.routeType}:${context.routePath ?? request.path}`,
      digest,
    });
  }
};
