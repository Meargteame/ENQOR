/**
 * Sign-in links. /auth/confirm (token_hash, works in any browser) and /auth/callback (PKCE code,
 * only the asking browser) must sign people in, or send them back with a message that says why.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = {
  verifyOtp: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  getUser: vi.fn(),
};
vi.mock("@/lib/supabase/server", () => ({ userDb: async () => ({ auth }) }));

import { GET as confirm } from "@/app/auth/confirm/route";
import { GET as callback } from "@/app/auth/callback/route";

const BASE = "https://www.enqor.site";
const where = (res: Response) => new URL(res.headers.get("location")!).pathname + new URL(res.headers.get("location")!).search;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  auth.verifyOtp.mockReset().mockResolvedValue({ error: null });
  auth.exchangeCodeForSession.mockReset().mockResolvedValue({ error: null });
  auth.getUser.mockReset().mockResolvedValue({ data: { user: null } });
});

describe("/auth/confirm (the link in the email templates)", () => {
  it("verifies the one-time token and goes to the app", async () => {
    const res = await confirm(new Request(`${BASE}/auth/confirm?token_hash=abc123&type=email`));
    expect(auth.verifyOtp).toHaveBeenCalledWith({ type: "email", token_hash: "abc123" });
    expect(res.status).toBe(307);
    expect(where(res)).toBe("/leads");
  });

  it("an expired or used link says so", async () => {
    auth.verifyOtp.mockResolvedValue({ error: { code: "otp_expired", message: "Email link is invalid or has expired" } });
    expect(where(await confirm(new Request(`${BASE}/auth/confirm?token_hash=abc&type=email`)))).toBe("/login?link=expired");
  });

  it("clicking it twice while already signed in just goes in", async () => {
    auth.verifyOtp.mockResolvedValue({ error: { code: "otp_expired", message: "x" } });
    auth.getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    expect(where(await confirm(new Request(`${BASE}/auth/confirm?token_hash=abc&type=email`)))).toBe("/leads");
  });

  it("a missing token or unknown type never reaches Supabase", async () => {
    expect(where(await confirm(new Request(`${BASE}/auth/confirm?type=email`)))).toBe("/login?link=failed");
    expect(where(await confirm(new Request(`${BASE}/auth/confirm?token_hash=abc&type=nonsense`)))).toBe("/login?link=failed");
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it("always redirects within the site", async () => {
    const res = await confirm(new Request(`${BASE}/auth/confirm?token_hash=abc&type=email&next=https://evil.example`));
    expect(new URL(res.headers.get("location")!).origin).toBe(BASE);
  });
});

describe("/auth/callback (older links)", () => {
  it("exchanges the code and goes to the app", async () => {
    expect(where(await callback(new Request(`${BASE}/auth/callback?code=c1`)))).toBe("/leads");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith("c1");
  });

  it("opened in another browser or device: says so", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: { code: "bad_code_verifier", message: "code challenge does not match previously saved code verifier" } });
    expect(where(await callback(new Request(`${BASE}/auth/callback?code=c1`)))).toBe("/login?link=browser");
  });

  it("expired link reported by Supabase: says so", async () => {
    expect(where(await callback(new Request(`${BASE}/auth/callback?error=access_denied&error_code=otp_expired`)))).toBe("/login?link=expired");
  });

  it("anything else: the general message", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: { code: "unexpected_failure", message: "boom" } });
    expect(where(await callback(new Request(`${BASE}/auth/callback?code=c1`)))).toBe("/login?link=failed");
  });

  it("already signed in (second click, other tab finished first): just goes in", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: { code: "flow_state_not_found", message: "x" } });
    auth.getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    expect(where(await callback(new Request(`${BASE}/auth/callback?code=c1`)))).toBe("/leads");
  });
});
