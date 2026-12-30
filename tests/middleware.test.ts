import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const user = { current: null as null | { id: string } };
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: user.current } }) } }),
}));

import { middleware } from "@/middleware";

const req = (path: string) => new NextRequest(`https://enqor.test${path}`);
const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  user.current = null;
});
afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("landing-only mode (Supabase keys missing from the build)", () => {
  beforeEach(() => {
    for (const k of ENV) delete process.env[k];
  });

  it("serves /login (which explains sign-in isn't on yet) instead of bouncing to the home page", async () => {
    const res = await middleware(req("/login"));
    expect(res.headers.get("location")).toBeNull();
  });

  it("answers API routes with a 503 that says what is wrong, never a redirect to a 200 page", async () => {
    for (const path of ["/api/health", "/api/twilio/voice", "/api/twilio/sms", "/api/cron/run"]) {
      const res = await middleware(req(path));
      expect(res.status, path).toBe(503);
      expect(res.headers.get("location")).toBeNull();
      expect((await res.json()).error).toMatch(/NEXT_PUBLIC_SUPABASE_URL/);
    }
  });

  it("still sends private app pages to the home page", async () => {
    const res = await middleware(req("/leads"));
    expect(res.headers.get("location")).toBe("https://enqor.test/");
  });
});

describe("connected mode", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://x.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  });

  it("lets signed-out visitors reach /login and the legal pages", async () => {
    for (const path of ["/login", "/privacy", "/terms", "/sms-terms", "/refunds", "/api/health", "/q/0123456789abcdef0123456789abcdef"]) {
      const res = await middleware(req(path));
      expect(res.headers.get("location"), path).toBeNull();
    }
  });

  it("sends signed-out visitors from app pages to /login (not the home page)", async () => {
    const res = await middleware(req("/leads"));
    expect(res.headers.get("location")).toBe("https://enqor.test/login");
  });

  it("lets a signed-in user through to app pages", async () => {
    user.current = { id: "u1" };
    const res = await middleware(req("/leads"));
    expect(res.headers.get("location")).toBeNull();
  });
});

describe("installable app files", () => {
  it("are served signed out, since phones fetch them without the session", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://x.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    for (const path of ["/manifest.webmanifest", "/sw.js", "/icon-192.png", "/apple-icon.png"]) {
      expect((await middleware(req(path))).headers.get("location"), path).toBeNull();
    }
    expect((await middleware(req("/leads"))).headers.get("location")).toBe("https://enqor.test/login");
  });
});
