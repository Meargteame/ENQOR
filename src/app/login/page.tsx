"use client";
import { useEffect, useState } from "react";
import { browserDb } from "@/lib/supabase/client";
import { AuthFrame, LeadStory } from "@/components/auth-aside";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  // /auth/callback sends people back here with ?link=failed when a link is expired, already used,
  // or was opened in a different browser from the one that asked for it.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("link") === "failed") {
      setError("That sign-in link didn't work. It may have expired, been used already, or been opened in a different browser. Enter your email to get a new one.");
      setState("error");
    }
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const { error } = await browserDb().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      setError(error.message);
      setState("error");
    } else setState("sent");
  }

  return (
    <AuthFrame aside={<LeadStory />}>
      {state === "sent" ? (
        <div role="status">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-mint" aria-hidden>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <rect x="2.5" y="4.5" width="15" height="11" rx="2" stroke="#1246cc" strokeWidth="1.5" />
              <path d="M3 5l7 6 7-6" stroke="#1246cc" strokeWidth="1.5" />
            </svg>
          </div>
          <h1 className="mt-6 text-[36px] leading-[1.05] tracking-[-0.035em] text-ink sm:text-[44px]" style={{ fontWeight: 500 }}>
            Check your email
          </h1>
          <p className="mt-4 text-[17px] leading-[1.55] text-muted">
            We sent a sign-in link to <span className="text-ink" style={{ fontWeight: 500 }}>{email}</span>. Open it on this device and browser.
          </p>
          <div className="mt-8 border-t border-line pt-5 text-[14px] text-muted">
            Wrong address or no email after a minute?{" "}
            <button type="button" className="link" onClick={() => setState("idle")}>Use a different email</button>
          </div>
        </div>
      ) : (
        <>
          <h1 className="text-[40px] leading-[1.02] tracking-[-0.02em] text-ink sm:text-[52px]" style={{ fontWeight: 500 }}>
            Never lose an enquiry to silence.
          </h1>
          <p className="mt-5 text-[17px] leading-[1.55] text-muted sm:text-[18px]">
            Sign in to see who&apos;s waiting for a call back, and everything said so far.
          </p>

          <form onSubmit={submit} className="mt-10">
            <label className="label" htmlFor="email">Work email</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                placeholder="you@yourcompany.com"
                className="input h-12 text-[16px] sm:flex-1"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <button className="btn-primary h-12 px-5 text-[15px]" disabled={state === "sending"}>
                {state === "sending" ? "Sending…" : "Email me a sign-in link"}
              </button>
            </div>
            {state === "error" ? (
              <p role="alert" className="mt-3 rounded-[8px] bg-negative-bg px-3 py-2 text-sm text-negative">{error}</p>
            ) : null}
            <p className="mt-4 text-[13px] text-faint">No password. We email you a one-time link.</p>
          </form>
        </>
      )}
    </AuthFrame>
  );
}
