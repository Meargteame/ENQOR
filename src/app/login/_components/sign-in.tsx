"use client";
import { useEffect, useState } from "react";
import { SIGNUP_COOKIE } from "@/lib/first-sign-in";
import { authMessage } from "@/lib/passwords";
import { browserDb } from "@/lib/supabase/client";
import { EmailField, PasswordField, Problem, TEXT_BUTTON } from "./fields";

/** signin and signup use a password; link and forgot only ask for the email. */
type Mode = "signin" | "signup" | "link" | "forgot";

const COPY: Record<Mode, { title: string; lead: string; button: string; busy: string }> = {
  signin: {
    title: "Never lose an enquiry to silence.",
    lead: "Sign in to see who’s waiting for a call back, and everything said so far.",
    button: "Sign in",
    busy: "Signing in…",
  },
  signup: {
    title: "Answer every enquiry, even after hours.",
    lead: "Enter your work email and choose a password. Then you’ll set up your business.",
    button: "Create my account",
    busy: "Creating…",
  },
  link: {
    title: "Sign in without a password.",
    lead: "Enter your work email and we’ll send a link that signs you in once.",
    button: "Email me a sign-in link",
    busy: "Sending…",
  },
  forgot: {
    title: "Set a new password.",
    lead: "Enter your work email and we’ll send a link to choose a new one.",
    button: "Email me a reset link",
    busy: "Sending…",
  },
};

const LINK_ERRORS: Record<string, string> = {
  expired: "That link has expired or was already used. Sign in with your password, or ask for a new link below.",
  browser: "That link was opened in a different browser or device from the one that asked for it. Sign in with your password here, or ask for a new link below and open it in this browser.",
  failed: "That link didn’t work. Sign in with your password, or ask for a new link below. If it keeps happening, use the newest email only.",
};

/** Email and password, with an emailed link as the other way in. A new account lands in onboarding. */
export function SignIn() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");
  const [unconfirmed, setUnconfirmed] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const asked = q.get("mode");
    if (asked === "signup" || asked === "link" || asked === "forgot") setMode(asked);
    // Team invites link here with the invitee's address filled in; the home page passes the one
    // typed there through this tab's storage.
    const given = q.get("email") ?? window.sessionStorage.getItem("signup-email");
    window.sessionStorage.removeItem("signup-email");
    if (given && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(given)) setEmail(given);
    // /auth/callback and /auth/confirm send people back with ?link= when a link can't be used.
    const link = q.get("link");
    if (link) {
      setError(LINK_ERRORS[link] ?? LINK_ERRORS.failed);
      setState("error");
    }
  }, []);

  function go(next: Mode) {
    setMode(next);
    setState("idle");
    setPassword("");
    setUnconfirmed(false);
  }

  function fail(e: { code?: string; message?: string; status?: number }) {
    setError(authMessage(e));
    setUnconfirmed(e.code === "email_not_confirmed");
    setState("error");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setUnconfirmed(false);
    const { auth } = browserDb();
    const back = `${window.location.origin}/auth/callback`;
    if (mode === "signin") {
      const { error } = await auth.signInWithPassword({ email, password });
      if (error) return fail(error);
      window.location.assign("/leads");
      return;
    }
    if (mode === "signup") {
      // Proves, when the address is confirmed, that this browser chose the password (first-sign-in.ts).
      const signup = crypto.randomUUID();
      document.cookie = `${SIGNUP_COOKIE}=${signup}; path=/auth; max-age=172800; samesite=lax${window.location.protocol === "https:" ? "; secure" : ""}`;
      const { data, error } = await auth.signUp({ email, password, options: { emailRedirectTo: back, data: { signup } } });
      if (error) return fail(error);
      if (data.session) {
        window.location.assign("/leads");
        return;
      }
      return setState("sent");
    }
    const { error } =
      mode === "forgot"
        ? await auth.resetPasswordForEmail(email, { redirectTo: back })
        : await auth.signInWithOtp({ email, options: { emailRedirectTo: back } });
    if (error) return fail(error);
    setState("sent");
  }

  async function resend() {
    setState("sending");
    const { error } = await browserDb().auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) return fail(error);
    setMode("signup");
    setState("sent");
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
          {mode === "forgot" ? (
            <>If <span className="text-white" style={{ fontWeight: 500 }}>{email}</span> has an account, a link to choose a new password is on its way.</>
          ) : (
            <>We sent a link to <span className="text-white" style={{ fontWeight: 500 }}>{email}</span>. {mode === "signup" ? "Open it to confirm your address and start." : "Open it to sign in."}</>
          )}
        </p>
        <div className="mt-8 border-t border-white/10 pt-5 text-[14px] leading-[1.7] text-white/55">
          Wrong address or no email after a minute?{" "}
          <button type="button" className={TEXT_BUTTON} onClick={() => setState("idle")}>
            Use a different email
          </button>
          {mode === "signup" ? (
            <p>
              Already have an account? We don’t send a second email.{" "}
              <button type="button" className={TEXT_BUTTON} onClick={() => go("signin")}>Sign in</button> or{" "}
              <button type="button" className={TEXT_BUTTON} onClick={() => go("forgot")}>set a new password</button>.
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  const c = COPY[mode];
  const tab = mode === "signup" ? "signup" : "signin";
  const withPassword = mode === "signin" || mode === "signup";
  return (
    <>
      <div role="tablist" aria-label="Sign in or create an account" className="mx-auto mb-9 inline-flex gap-0.5 rounded-full bg-white/6 p-[3px] ring-1 ring-white/10">
        {(["signin", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={tab === m}
            onClick={() => go(m)}
            className={`h-8 rounded-full px-4 text-[13px] transition-colors ${tab === m ? "bg-white text-ink" : "text-white/60 hover:text-white"}`}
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
        <div className="space-y-4">
          <EmailField value={email} onChange={setEmail} />
          {withPassword ? <PasswordField key={mode} value={password} onChange={setPassword} fresh={mode === "signup"} /> : null}
        </div>
        <button className="btn-primary mt-5 h-12 w-full px-5 text-[15px]" disabled={state === "sending"}>
          {state === "sending" ? c.busy : c.button}
        </button>
        {state === "error" ? (
          <Problem>
            {error}
            {unconfirmed ? (
              <>
                {" "}
                <button type="button" className="underline underline-offset-4" onClick={resend}>Send it again</button>
              </>
            ) : null}
          </Problem>
        ) : null}
        {mode === "signin" ? (
          <p className="mt-5 flex flex-wrap justify-between gap-x-6 gap-y-2 text-[14px]">
            <button type="button" className={TEXT_BUTTON} onClick={() => go("forgot")}>Forgot password?</button>
            <button type="button" className={TEXT_BUTTON} onClick={() => go("link")}>Email me a sign-in link instead</button>
          </p>
        ) : null}
        {withPassword ? null : (
          <p className="mt-5 text-[14px]">
            <button type="button" className={TEXT_BUTTON} onClick={() => go("signin")}>Sign in with a password</button>
          </p>
        )}
      </form>
    </>
  );
}
