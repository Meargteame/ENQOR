/** A failed sign-in check is not a sign-out. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Answer = { data: { user: { id: string } | null }; error: { status?: number; name: string } | null };
const answers: Array<Answer | Error> = [];
const getUser = vi.fn(async () => {
  const a = answers.length > 1 ? answers.shift()! : answers[0];
  if (a instanceof Error) throw a;
  return a;
});
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser } }) }));

import { middleware } from "@/middleware";
import { whoIsSignedIn } from "@/lib/sign-in";

const yes: Answer = { data: { user: { id: "u1" } }, error: null };
const no = (status: number | undefined, name = "AuthApiError"): Answer => ({ data: { user: null }, error: { status, name } });
const set = (...a: Array<Answer | Error>) => answers.splice(0, answers.length, ...a);
const ask = () => whoIsSignedIn({ getUser } as never);
const open = (path: string) => middleware(new NextRequest(`https://enqor.test${path}`));

beforeEach(() => {
  getUser.mockClear();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
});

describe("who is signed in", () => {
  it("believes a clear no the first time", async () => {
    for (const a of [no(400, "AuthSessionMissingError"), no(401), no(403), { data: { user: null }, error: null }]) {
      getUser.mockClear();
      set(a);
      expect(await ask()).toEqual({ user: null, unsure: false });
      expect(getUser).toHaveBeenCalledTimes(1);
    }
  });

  it("asks once more when it couldn't find out", async () => {
    set(no(503, "AuthRetryableFetchError"), yes);
    expect(await ask()).toEqual({ user: { id: "u1" }, unsure: false });
    for (const a of [no(429), no(500), no(0, "AuthRetryableFetchError"), new TypeError("fetch failed")]) {
      set(a);
      expect(await ask()).toEqual({ user: null, unsure: true });
    }
  });
});

describe("opening a page while the check is down", () => {
  it("lets nobody in, but doesn't sign them out", async () => {
    set(no(429));
    const res = await open("/leads");
    expect(res.status).toBe(503);
    expect(res.headers.get("location")).toBeNull();
    expect(await res.text()).toContain("still signed in");
    expect((await open("/login")).status).toBe(200);
  });

  it("still sends people who are signed out to the sign-in page", async () => {
    set(no(400, "AuthSessionMissingError"));
    expect((await open("/leads")).headers.get("location")).toBe("https://enqor.test/login");
  });
});
