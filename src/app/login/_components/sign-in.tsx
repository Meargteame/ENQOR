"use client";
import { useEffect, useState } from "react";
import { browserDb } from "@/lib/supabase/client";

type Mode = "signin" | "signup";

const COPY: Record<Mode, { title: string; lead: string; button: string }> = {
  signin: {
    title: "Never lose an enquiry to silence.",
    lead: "Sign in to see who’s waiting for a call back, and everything said so far.",
    button: "Email me a sign-in link",
  },
  signup: {
    title: "Answer every enquiry, even after hours.",
    lead: "Enter your work email. We’ll send a link, then you’ll set up your business.",
    button: "Create my account",
  },
};

/**
 * Magic-link sign in / sign up on a dark ground. The same link does both: a new address gets an
 * account and lands in onboarding. The mode only changes the words.
 */
export function SignIn() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("mode") === "signup") setMode("signup");
    // Team invites link here with the invitee's address filled in.
    const invited = q.get("email");
    if (invited && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invited)) setEmail(invited);
    // /auth/callback sends people back with ?link=failed when a link is expired, already used,
    // or was opened in a different browser from the one that asked for it.
    const LINK_ERRORS: Record<string, string> = {
      expired: "That sign-in link has expired or was already used. Enter your email to get a new one.",
      browser: "That link was opened in a different browser or device from the one that asked for it. Enter your email here to get a new one, and open it in this browser.",
      failed: "That sign-in link didn’t work. Enter your email to get a new one. If it keeps happening, use the newest email only.",
    };
    const link = q.get("link");
    if (link) {
      setError(LINK_ERRORS[link] ?? LINK_ERRORS.failed);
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

  if (state === "sent") {
    return (
      <div role="status">
        <div className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-white/8 ring-1 ring-white/12" aria-hidden>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#8fb0ff" strokeWidth="1.5">
            <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
            <path d="M3 5l7 6 7-6" />
          </svg>
        </div>
        <h1 className="mt-6 text-[36px] leading-[1.05] tracking-[-0.03em] text-white sm:text-[44px]" style={{ fontWeight: 500 }}>
          Check your email
        </h1>
        <p className="mt-4 text-[17px] leading-[1.55] text-white/65">
          We sent a link to <span className="text-white" style={{ fontWeight: 500 }}>{email}</span>. Open it on this device and browser.
        </p>
        <div className="mt-8 border-t border-white/10 pt-5 text-[14px] text-white/55">
          Wrong address or no email after a minute?{" "}
          <button type="button" className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white" onClick={() => setState("idle")}>
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  const c = COPY[mode];
  return (
    <>
      <div role="tablist" aria-label="Sign in or create an account" className="mx-auto mb-9 inline-flex gap-0.5 rounded-full bg-white/6 p-[3px] ring-1 ring-white/10">
        {(["signin", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`h-8 rounded-full px-4 text-[13px] transition-colors ${mode === m ? "bg-white text-ink" : "text-white/60 hover:text-white"}`}
            style={{ fontWeight: 500 }}
          >
            {m === "signin" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>

      <h1 className="text-[40px] leading-[1.02] tracking-[-0.025em] text-balance text-white sm:text-[52px]" style={{ fontWeight: 500 }}>
        {c.title}
      </h1>
      <p className="mt-5 text-[17px] leading-[1.55] text-white/65 sm:text-[18px]">{c.lead}</p>

      <form onSubmit={submit} className="mt-10">
        <label className="mb-1.5 block text-[13px] text-white/60" style={{ fontWeight: 500 }} htmlFor="email">Work email</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            placeholder="you@yourcompany.com"
            className="block h-12 w-full rounded-full border border-white/15 bg-white/6 px-5 text-[16px] text-white transition-colors placeholder:text-white/35 hover:border-white/30 focus:border-white/60 focus:bg-white/10 focus:outline-none sm:flex-1"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="btn-primary h-12 px-5 text-[15px]" disabled={state === "sending"}>
            {state === "sending" ? "Sending…" : c.button}
          </button>
        </div>
        {state === "error" ? (
          <p role="alert" className="mt-3 rounded-[10px] bg-[#c4232f]/18 px-3.5 py-2.5 text-sm text-[#ffb3b9] ring-1 ring-[#c4232f]/40">{error}</p>
        ) : null}
        <p className="mt-4 text-[13px] text-white/45">No password. We email you a one-time link.</p>
      </form>
    </>
  );
}
