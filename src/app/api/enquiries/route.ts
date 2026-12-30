import { NextResponse, after } from "next/server";
import { z } from "zod";
import { captureEnquiry, loadOrgByKey } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { SERVICE_TYPES, LEAD_SOURCES, type Organization } from "@/lib/types";
import { verifyApiKey } from "@/lib/integrations/api-keys";
import { isTextableNumber, normalizeEmail, normalizePhone } from "@/lib/workflows/rules";
import { clientIp, withinRateLimit } from "@/lib/http/rate-limit";
import { captchaPasses } from "@/lib/http/captcha";

// Generous for real customers, tight for scripts (FIX-LIST S-4).
const IP_LIMIT_PER_10_MIN = 5;
const FORM_LIMIT_PER_HOUR = 40;
const API_LIMIT_PER_HOUR = 300;

// Authorization is deliberately not an allowed header: API keys are for servers, not browsers.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const Body = z.object({
  key: z.string().min(8).optional(), // form key; not needed with an API key
  name: z.string().max(120).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().max(200).optional().nullable(),
  address: z.string().max(300).optional().nullable(),
  message: z.string().max(4000).optional().nullable(),
  service_type: z.enum(SERVICE_TYPES).optional().nullable(),
  source: z.enum(LEAD_SOURCES).optional().nullable(),
  sms_consent: z.union([z.boolean(), z.literal("on"), z.literal("true"), z.literal("false")]).optional(),
  consent_text: z.string().max(1000).optional().nullable(),
  // Links from ads get long (click IDs). A long link must never cost the business an enquiry.
  page_url: z.string().transform((u) => u.slice(0, 4000)).optional().nullable(),
  website: z.string().optional().nullable(), // honeypot: real people leave it empty
  captcha: z.string().max(2048).optional().nullable(), // Turnstile token, when the captcha is on
});

const tooMany = () =>
  NextResponse.json(
    { ok: false, error: "Too many enquiries just now. Please call us instead, or try again in a few minutes." },
    { status: 429, headers: { ...cors, "Retry-After": "600" } },
  );

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}

/**
 * Capture endpoint. Browsers (hosted form, website embeds) send the business's form key; servers can
 * instead send `Authorization: Bearer enq_live_…` (an API key from Integrations).
 */
export async function POST(req: Request) {
  let keyOrg: Organization | null = null;
  if (req.headers.get("authorization")) {
    const r = await verifyApiKey(req);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 401, headers: cors });
    keyOrg = r.org;
  }
  const type = req.headers.get("content-type") ?? "";
  const raw = type.includes("application/json")
    ? await req.json().catch(() => ({}))
    : Object.fromEntries((await req.formData().catch(() => new FormData())).entries());
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid enquiry", issues: parsed.error.issues }, { status: 400, headers: cors });
  }
  const b = parsed.data;
  if (b.website) return NextResponse.json({ ok: true }, { headers: cors }); // bot: pretend success
  if (!b.phone && !b.email) {
    return NextResponse.json({ ok: false, error: "Please give a phone number or email." }, { status: 400, headers: cors });
  }
  const phone = normalizePhone(b.phone);
  if (phone && !isTextableNumber(phone)) {
    return NextResponse.json({ ok: false, error: "Please enter a US or Canadian phone number." }, { status: 400, headers: cors });
  }
  // Something has to be reachable, or the lead is useless (and a malformed email is refused, S-5).
  if (!phone && !normalizeEmail(b.email)) {
    return NextResponse.json(
      { ok: false, error: b.phone ? "Please check the phone number." : "Please check the email address." },
      { status: 400, headers: cors },
    );
  }
  // Public form submissions are limited per visitor before anything else is looked up (S-4).
  if (!keyOrg && !(await withinRateLimit(`enquiry:ip:${clientIp(req)}`, IP_LIMIT_PER_10_MIN, 600))) {
    return tooMany();
  }
  // With the captcha on, form submissions must pass it; API keys (servers) never need it.
  if (!keyOrg && !(await captchaPasses(b.captcha, clientIp(req)))) {
    return NextResponse.json(
      { ok: false, error: "Please complete the quick check above the button and try again." },
      { status: 400, headers: cors },
    );
  }
  const org = keyOrg ?? (b.key ? await loadOrgByKey(b.key) : null);
  if (!org) return NextResponse.json({ ok: false, error: b.key ? "Unknown form key" : "Missing form key" }, { status: 404, headers: cors });
  if (!(await withinRateLimit(`enquiry:org:${org.id}:${keyOrg ? "api" : "form"}`, keyOrg ? API_LIMIT_PER_HOUR : FORM_LIMIT_PER_HOUR, 3600))) {
    return tooMany();
  }

  const consent = b.sms_consent === true || b.sms_consent === "on" || b.sms_consent === "true";
  const { lead, isNew } = await captureEnquiry(org, {
    name: b.name,
    phone: b.phone,
    email: b.email,
    address: b.address,
    message: b.message,
    serviceType: b.service_type ?? null,
    // Only a server with an API key may say where a lead came from. A browser could otherwise claim
    // "sms", which skips the consent check on the acknowledgement text (S-4).
    source: keyOrg ? b.source ?? "web_form" : "web_form",
    smsConsent: consent,
    consentText: consent ? b.consent_text ?? null : null,
    consentSource: consent ? `web_form:${(b.page_url ?? req.headers.get("referer") ?? "unknown").slice(0, 500)}` : null,
    origin: { url: b.page_url ?? req.headers.get("referer") },
  });

  // Send the acknowledgement and staff alert now instead of waiting for the next cron tick.
  after(() => runDueJobs().catch((e) => console.error("runDueJobs after enquiry", e)));
  return NextResponse.json({ ok: true, leadId: lead.id, duplicate: !isNew }, { headers: cors });
}
