"use client";
import { useState } from "react";
import { MIN_PASSWORD } from "@/lib/passwords";

export const INPUT =
  "block h-12 w-full rounded-full border border-white/15 bg-white/6 px-5 text-[16px] text-white transition-colors placeholder:text-white/35 hover:border-white/30 focus:border-white/60 focus:bg-white/10 focus:outline-none";
export const TEXT_BUTTON = "text-white underline decoration-white/30 underline-offset-4 hover:decoration-white";
const LABEL = "mb-1.5 block text-[13px] text-white/60";

export function EmailField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className={LABEL} style={{ fontWeight: 500 }} htmlFor="email">Work email</label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        placeholder="you@yourcompany.com"
        className={INPUT}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** `fresh`: choosing a new password, so the browser offers to make one and the length is checked. */
export function PasswordField({ value, onChange, fresh = false, label = "Password" }: { value: string; onChange: (v: string) => void; fresh?: boolean; label?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label className={LABEL} style={{ fontWeight: 500 }} htmlFor="password">{label}</label>
      <div className="relative">
        <input
          id="password"
          name="password"
          type={shown ? "text" : "password"}
          required
          minLength={fresh ? MIN_PASSWORD : undefined}
          maxLength={72}
          autoComplete={fresh ? "new-password" : "current-password"}
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={fresh ? "password-hint" : undefined}
          className={`${INPUT} pr-20`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          onClick={() => setShown(!shown)}
          aria-label={shown ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-1.5 my-auto h-9 rounded-full px-3.5 text-[13px] text-white/60 hover:text-white"
          style={{ fontWeight: 500 }}
        >
          {shown ? "Hide" : "Show"}
        </button>
      </div>
      {fresh ? <p id="password-hint" className="mt-2 text-[13px] text-white/45">At least {MIN_PASSWORD} characters.</p> : null}
    </div>
  );
}

export function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="mt-3 rounded-[10px] bg-[#c4232f]/18 px-3.5 py-2.5 text-sm text-[#ffb3b9] ring-1 ring-[#c4232f]/40">{children}</p>
  );
}
