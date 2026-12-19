"use client";
import Link from "next/link";
import { useEffect } from "react";
import { reportClientError } from "@/components/error-reporter";
import { userMessageFromDigest } from "@/lib/errors";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
    // Server errors (with a digest) were recorded on the server; this catches errors from the browser.
    reportClientError(error);
  }, [error]);
  // In production Next hides server error messages; our own (UserError) messages travel in the digest.
  const userMessage = userMessageFromDigest(error.digest);
  const message =
    userMessage ??
    (error.message && !error.message.startsWith("An error occurred in the Server Components render")
      ? error.message
      : "Something went wrong while saving or loading this page.");
  return (
    <div className="mx-auto max-w-[640px] pt-6 lg:pt-12">
      <div role="alert" className="panel overflow-hidden">
        <div className="p-6 sm:p-8">
          <div className="flex items-center gap-2.5 text-[13px] text-negative" style={{ fontWeight: 500 }}>
            <span className="h-2 w-2 rounded-full bg-negative" aria-hidden /> Error
          </div>
          <h1 className="page-title mt-3">{userMessage ? "Please check this" : "That didn\u2019t work"}</h1>
          <p className="mt-4 rounded-[8px] bg-negative-bg px-4 py-3 text-[15px] leading-6 text-ink">{message}</p>
          <p className="mt-4 text-[14px] leading-6 text-muted">
            {userMessage
              ? "Nothing was changed. Go back, fix it and try again."
              : "Nothing else was changed. Try again, and if it keeps happening check Activity for alerts."}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper px-6 py-3 sm:px-8">
          {error.digest && !userMessage ? (
            <span className="text-[13px] text-faint">
              Reference <span className="num text-muted">{error.digest}</span>
            </span>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap gap-2">
            <Link href="/leads" className="btn-secondary">Back to leads</Link>
            {userMessage ? (
              <button type="button" onClick={() => window.history.back()} className="btn-primary">Go back</button>
            ) : (
              <button type="button" onClick={reset} className="btn-primary">Try again</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
