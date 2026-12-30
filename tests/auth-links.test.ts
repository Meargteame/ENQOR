/**
 * Sign-in links. /auth/confirm (token_hash, works in any browser) and /auth/callback (PKCE code,
 * only the asking browser) must sign people in, or send them back with a message that says why.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = {
  verifyOtp: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  getUser: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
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
  auth.updateUser.mockReset().mockResolvedValue({ error: null });
  auth.signOut.mockReset().mockResolvedValue({ error: null });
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

describe("forgot password", () => {
  it("the email's link goes to choosing a new password", async () => {
    const res = await confirm(new Request(`${BASE}/auth/confirm?token_hash=abc&type=recovery`));
    expect(auth.verifyOtp).toHaveBeenCalledWith({ type: "recovery", token_hash: "abc" });
    expect(where(res)).toBe("/set-password");
  });

  it("so does the older kind of link", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ data: { redirectType: "recovery" }, error: null });
    expect(where(await callback(new Request(`${BASE}/auth/callback?code=c1`)))).toBe("/set-password");
    auth.exchangeCodeForSession.mockResolvedValue({ data: { redirectType: null }, error: null });
    expect(where(await callback(new Request(`${BASE}/auth/callback?code=c1`)))).toBe("/leads");
  });

  it("a used-up link lets nobody in", async () => {
    auth.verifyOtp.mockResolvedValue({ error: { code: "otp_expired", message: "x" } });
    expect(where(await confirm(new Request(`${BASE}/auth/confirm?token_hash=abc&type=recovery`)))).toBe("/login?link=expired");
  });
});

describe("the first time an address is confirmed", () => {
  const account = (signup?: string, agoMs = 0) => ({ data: { user: { id: "u1", last_sign_in_at: new Date().toISOString(), email_confirmed_at: new Date(Date.now() - agoMs).toISOString(), user_metadata: { signup } } }, error: null });
  const open = (type: string, cookie = "") => confirm(new Request(`${BASE}/auth/confirm?token_hash=abc&type=${type}`, { headers: { cookie } }));

  it("keeps the password when this browser chose it", async () => {
    auth.verifyOtp.mockResolvedValue(account("mine"));
    expect(where(await open("email", "a=b; enqor-signup=mine"))).toBe("/leads");
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("throws the password away when somebody else may have chosen it", async () => {
    for (const [made, cookie] of [["strangers", "enqor-signup=mine"], ["strangers", ""], [undefined, ""], [undefined, "enqor-signup=mine"]] as const) {
      for (const type of ["email", "recovery"]) {
        auth.updateUser.mockClear();
        auth.verifyOtp.mockResolvedValue(account(made));
        expect(where(await open(type, cookie))).toBe("/set-password");
        expect(auth.updateUser.mock.calls[0][0].password.length).toBeGreaterThan(30);
      }
    }
    auth.exchangeCodeForSession.mockResolvedValue(account("strangers"));
    expect(where(await callback(new Request(`${BASE}/auth/callback?code=c1`)))).toBe("/set-password");
  });

  it("lets nobody in if that password couldn't be thrown away", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    auth.updateUser.mockResolvedValue({ error: { code: "unexpected_failure", message: "x" } });
    auth.verifyOtp.mockResolvedValue(account("strangers"));
    expect(where(await open("email"))).toBe("/login?mode=forgot&link=failed");
    expect(auth.signOut).toHaveBeenCalled();
  });

  it("leaves the password alone on every later link", async () => {
    auth.verifyOtp.mockResolvedValue(account("mine", 30_000));
    expect(where(await open("email"))).toBe("/leads");
    expect(auth.updateUser).not.toHaveBeenCalled();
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
