/** FIX-LIST S-4: the public enquiry endpoint can't be used for SMS pumping, spam bursts or links in texts. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: () => {} };
});

import { POST } from "@/app/api/enquiries/route";
import { sendSms } from "@/lib/integrations/sms";
import { cleanName, isTextableNumber } from "@/lib/workflows/rules";

const ORG_ID = "org-1";
let ipSeq = 0;

function post(body: Record<string, unknown>, ip = `203.0.113.${++ipSeq}`) {
  return POST(
    new Request("https://www.enqor.site/api/enquiries", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({ key: "pk_test_123", message: "AC is making a noise", ...body }),
    }),
  );
}

beforeEach(() => {
  db = new FakeDb();
  db.rows("organizations").push(
    db.insertRow("organizations", { id: ORG_ID, name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: "+15125550199", public_key: "pk_test_123" }),
  );
});

describe("only US and Canadian numbers (S-4)", () => {
  it("rejects an international number on the form", async () => {
    const res = await post({ phone: "+44 7700 900123", sms_consent: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/US or Canadian/);
    expect(db.rows("leads")).toHaveLength(0);
  });

  it("rejects Caribbean +1 numbers, which are billed as international", async () => {
    expect((await post({ phone: "+1 876 555 0142" })).status).toBe(400);
    expect((await post({ phone: "(809) 555-0142" })).status).toBe(400);
    expect(db.rows("leads")).toHaveLength(0);
  });

  it("accepts US and Canadian numbers", async () => {
    expect((await post({ phone: "(512) 555-0142" })).status).toBe(200);
    expect((await post({ phone: "+1 416 555 0142" })).status).toBe(200);
    expect(db.rows("leads")).toHaveLength(2);
  });

  it("sendSms itself refuses anything else, whatever the entry point (e.g. a spoofed caller ID)", async () => {
    await expect(sendSms({ to: "+447700900123", from: "+15125550199", body: "hi" })).rejects.toMatchObject({ retryable: false });
    await expect(sendSms({ to: "+18765550142", from: "+15125550199", body: "hi" })).rejects.toMatchObject({ retryable: false });
    await expect(sendSms({ to: "+15125550142", from: "+15125550199", body: "hi" })).resolves.toMatchObject({ status: "simulated" });
  });

  it("isTextableNumber keeps US territories and Canada", () => {
    expect(isTextableNumber("+17875551234")).toBe(true); // Puerto Rico
    expect(isTextableNumber("+16045551234")).toBe(true); // Vancouver
    expect(isTextableNumber("+12425551234")).toBe(false); // Bahamas
    expect(isTextableNumber("+1512555014")).toBe(false); // too short
    expect(isTextableNumber(null)).toBe(false);
  });
});

describe("rate limits (S-4)", () => {
  it("one visitor gets 5 enquiries per 10 minutes, then a polite 429", async () => {
    const results: number[] = [];
    for (let i = 0; i < 7; i++) results.push((await post({ phone: `(512) 555-01${10 + i}` }, "198.51.100.7")).status);
    expect(results).toEqual([200, 200, 200, 200, 200, 429, 429]);
    const res = await post({ phone: "(512) 555-0199" }, "198.51.100.7");
    expect((await res.json()).error).toMatch(/call us/i);
    expect(db.rows("leads")).toHaveLength(5);
  });

  it("a business's form takes at most 40 enquiries an hour, even from many IPs", async () => {
    let ok = 0;
    let limited = 0;
    for (let i = 0; i < 45; i++) {
      const s = (await post({ email: `person${i}@example.com` })).status;
      if (s === 200) ok++;
      if (s === 429) limited++;
    }
    expect(ok).toBe(40);
    expect(limited).toBe(5);
  });

  it("a database problem doesn't block real customers", async () => {
    const rpc = db.rpc.bind(db);
    db.rpc = (async (name: string, args: Record<string, unknown>) => {
      if (name === "hit_rate_limit") return { data: null, error: { message: "db down" } };
      return rpc(name, args);
    }) as typeof db.rpc;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post({ phone: "(512) 555-0142" })).status).toBe(200);
    spy.mockRestore();
  });
});

describe("browsers can't pick the source (S-4)", () => {
  it("a form post claiming source 'sms' is stored as a web form lead, so consent rules apply", async () => {
    await post({ phone: "(512) 555-0142", source: "sms" });
    expect(db.rows("leads")[0]).toMatchObject({ source: "web_form", sms_consent: false });
  });
});

describe("no links in names (S-4)", () => {
  it("strips links from the name before it can reach a text", async () => {
    await post({ phone: "(512) 555-0142", name: "Claim your prize at bit.ly/x1 now" });
    expect(db.rows("leads")[0].name).toBe("Claim your prize at now");
  });

  it("leaves real names alone", () => {
    for (const n of ["Dana Rivera", "José O'Neil-Smith", "Dr. Ann Lee", "Mary Ann St.John", "J. R. Smith"]) expect(cleanName(n)).toBe(n);
    expect(cleanName("www.evil.com")).toBeNull();
    expect(cleanName("see https://evil.co/x")).toBe("see");
  });
});

describe("a crafted email can't touch another customer's lead (S-5)", () => {
  it("refuses an email that carries filter syntax, and leaves the existing lead alone", async () => {
    expect((await post({ phone: "(512) 555-0142", name: "Real Customer", sms_consent: false })).status).toBe(200);
    const res = await post({ email: "x@y.z,id.not.is.null", sms_consent: true, message: "injected" });
    expect(res.status).toBe(400);
    expect(db.rows("leads")).toHaveLength(1);
    expect(db.rows("leads")[0]).toMatchObject({ name: "Real Customer", sms_consent: false });
    expect(db.rows("leads")[0].message).not.toMatch(/injected/);
  });

  it("normalizeEmail refuses filter characters but keeps real addresses", async () => {
    const { normalizeEmail } = await import("@/lib/workflows/rules");
    for (const bad of ["x@y.z,id.not.is.null", 'a"b@c.com', "a@b.com)", "a(b@c.com", "a\\b@c.com"]) expect(normalizeEmail(bad)).toBeNull();
    for (const good of ["jane.doe+hvac@example.com", "o'neil@example.ie".replace("'", ""), "x_y-z@sub.example.co.uk"]) expect(normalizeEmail(good)).toBe(good);
  });

  it("an unreachable enquiry (bad phone, no email) is refused rather than saved", async () => {
    const res = await post({ phone: "12345" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/phone number/);
  });
});

describe("optional captcha on the public form", () => {
  const realFetch = globalThis.fetch;
  const verify = (answer: () => Promise<Response>) => {
    const calls: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url).includes("challenges.cloudflare.com")) {
        calls.push(JSON.parse(String(init?.body)));
        return answer();
      }
      return realFetch(url, init);
    }) as typeof fetch;
    return calls;
  };
  const on = () => {
    vi.stubEnv("TURNSTILE_SITE_KEY", "site-key");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "secret-key");
  };
  beforeEach(() => {
    vi.unstubAllEnvs();
    globalThis.fetch = realFetch;
  });

  it("is off without keys: no token needed", async () => {
    expect((await post({ phone: "(512) 555-0142" })).status).toBe(200);
  });

  it("when on, a form post without a valid token is refused and nothing is saved", async () => {
    on();
    const calls = verify(async () => new Response(JSON.stringify({ success: false }), { status: 200 }));
    expect((await post({ phone: "(512) 555-0142" })).status).toBe(400);
    const res = await post({ phone: "(512) 555-0142", captcha: "bad-token" }, "198.51.100.7");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/quick check/);
    expect(calls.at(-1)).toMatchObject({ secret: "secret-key", response: "bad-token", remoteip: "198.51.100.7" });
    expect(db.rows("leads")).toHaveLength(0);
  });

  it("when on, a good token gets through", async () => {
    on();
    verify(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));
    expect((await post({ phone: "(512) 555-0142", captcha: "good-token" })).status).toBe(200);
    expect(db.rows("leads")).toHaveLength(1);
  });

  it("if Cloudflare can't be reached, the customer still gets through", async () => {
    on();
    verify(async () => {
      throw new Error("network down");
    });
    expect((await post({ phone: "(512) 555-0142", captcha: "any" })).status).toBe(200);
  });
});
