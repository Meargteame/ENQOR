/** Email + password sign-in: what the screens call, and what they say when it fails. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { authMessage, MIN_PASSWORD } from "@/lib/passwords";

const read = (f: string) => readFileSync(f, "utf8");

describe("what people are told", () => {
  it("a wrong password doesn't say whether the account exists, and shows the way for link-only accounts", () => {
    const said = authMessage({ code: "invalid_credentials", message: "Invalid login credentials", status: 400 });
    expect(said).toContain("don’t match");
    expect(said).toContain("Forgot password?");
    expect(said).not.toMatch(/no account|not found|doesn’t exist/i);
  });

  it("an address that isn't confirmed yet, a weak password, and too many tries each get their own words", () => {
    expect(authMessage({ code: "email_not_confirmed", status: 400 })).toContain("Confirm your email");
    expect(authMessage({ code: "weak_password", status: 422 })).toContain(`${MIN_PASSWORD} characters`);
    expect(authMessage({ code: "over_email_send_rate_limit", status: 429 })).toContain("Wait a minute");
    expect(authMessage({ status: 429 })).toContain("Too many tries");
  });

  it("being offline is not blamed on the password", () => {
    expect(authMessage({ message: "Failed to fetch", status: 0 })).toContain("couldn’t reach");
    expect(authMessage({ message: "{}", status: 503 })).toContain("couldn’t reach");
  });

  it("anything unknown still says something", () => {
    expect(authMessage({ code: "new_code", message: "Read me", status: 400 })).toBe("Read me");
    expect(authMessage({ status: 400 })).toBeTruthy();
  });
});

describe("the screens", () => {
  it("changing a password needs a signed-in person and signs out everyone else", () => {
    expect(read("src/app/set-password/page.tsx")).toContain("await requireUser()");
    expect(read("src/app/set-password/set-password.tsx")).toContain('signOut({ scope: "others" })');
    expect(read("src/middleware.ts")).not.toContain("set-password");
  });

  it("a password never goes into the address bar or the browser's storage", () => {
    for (const f of ["src/app/login/_components/sign-in.tsx", "src/app/set-password/set-password.tsx"]) {
      expect(read(f)).not.toMatch(/(setItem|assign|replace)\([^)]*password/i);
    }
  });
});
