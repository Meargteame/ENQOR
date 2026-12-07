"use client";
import { useEffect } from "react";
import { reportClientError } from "@/components/error-reporter";
import "./globals.css";

/** Last-resort page when even the root layout fails. Kept plain on purpose. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportClientError(error), [error]);
  return (
    <html lang="en">
      <body>
        <main className="mx-auto max-w-[560px] px-6 pt-24">
          <div role="alert" className="panel p-8">
            <div className="flex items-center gap-2.5 text-[13px] text-negative" style={{ fontWeight: 500 }}>
              <span className="h-2 w-2 rounded-full bg-negative" aria-hidden /> Error
            </div>
            <h1 className="page-title mt-3">ENQOR hit a problem</h1>
            <p className="mt-4 text-[15px] leading-6 text-muted">We&apos;ve been told about it. Try again in a moment.</p>
            {error.digest ? <p className="mt-3 text-[13px] text-faint">Reference <span className="num">{error.digest}</span></p> : null}
            <button type="button" onClick={reset} className="btn-primary mt-6">Try again</button>
          </div>
        </main>
      </body>
    </html>
  );
}
