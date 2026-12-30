"use client";
import Link from "next/link";
import { useState } from "react";
import { authMessage } from "@/lib/passwords";
import { browserDb } from "@/lib/supabase/client";
import { PasswordField, Problem, TEXT_BUTTON } from "../login/_components/fields";

export function SetPassword({ email }: { email: string }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { auth } = browserDb();
    const { error } = await auth.updateUser({ password });
    if (error) {
      setError(authMessage(error));
      setBusy(false);
      return;
    }
    // Whoever else was signed in with the old password is signed out.
    await auth.signOut({ scope: "others" });
    window.location.assign("/leads");
  }

  return (
    <>
      <h1 className="text-[40px] leading-[1.02] tracking-[-0.025em] text-balance text-white sm:text-[52px]" style={{ fontWeight: 500 }}>
        Choose your password.
      </h1>
      <p className="mt-5 text-[17px] leading-[1.55] text-white/65 sm:text-[18px]">
        For <span className="text-white" style={{ fontWeight: 500 }}>{email}</span>. Any other devices are signed out.
      </p>
      <form onSubmit={submit} className="mt-10">
        {/* Lets password managers save the new password against the right account. */}
        <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
        <PasswordField value={password} onChange={setPassword} fresh label="New password" />
        <button className="btn-primary mt-5 h-12 w-full px-5 text-[15px]" disabled={busy}>
          {busy ? "Saving…" : "Save password"}
        </button>
        {error ? <Problem>{error}</Problem> : null}
        <p className="mt-5 text-[14px]">
          <Link href="/leads" className={TEXT_BUTTON}>Skip for now</Link>
        </p>
      </form>
    </>
  );
}
