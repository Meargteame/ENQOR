"use client";
import { useEffect } from "react";

const sent = new Set<string>();

/** Sends a browser error to /api/errors once per page load per message. Never throws. */
export function reportClientError(e: { message?: string; stack?: string; digest?: string } | unknown) {
  try {
    const err = (e ?? {}) as { message?: string; stack?: string; digest?: string };
    const message = String(err.message ?? e ?? "").slice(0, 1000);
    if (!message || err.digest || sent.has(message) || sent.size > 20) return;
    sent.add(message);
    const body = JSON.stringify({ message, stack: err.stack?.slice(0, 6000), url: location.pathname });
    fetch("/api/errors", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  } catch {
    /* reporting must never break the page */
  }
}

/** Mounted once in the root layout: catches uncaught errors and rejected promises in the browser. */
export function ErrorReporter() {
  useEffect(() => {
    const onError = (ev: ErrorEvent) => {
      // Cross-origin script errors arrive as "Script error." with no detail; nothing to act on.
      if (!ev.message || ev.message === "Script error.") return;
      reportClientError(ev.error ?? { message: ev.message });
    };
    const onRejection = (ev: PromiseRejectionEvent) => reportClientError(ev.reason instanceof Error ? ev.reason : { message: String(ev.reason) });
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
