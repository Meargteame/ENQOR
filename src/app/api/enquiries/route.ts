import { NextResponse, after } from "next/server";
import { z } from "zod";
import { captureEnquiry, loadOrgByKey } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { SERVICE_TYPES, LEAD_SOURCES, type Organization } from "@/lib/types";
import { verifyApiKey } from "@/lib/integrations/api-keys";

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
  page_url: z.string().max(500).optional().nullable(),
  website: z.string().optional().nullable(), // honeypot: real people leave it empty
});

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
  const org = keyOrg ?? (b.key ? await loadOrgByKey(b.key) : null);
  if (!org) return NextResponse.json({ ok: false, error: b.key ? "Unknown form key" : "Missing form key" }, { status: 404, headers: cors });

  const consent = b.sms_consent === true || b.sms_consent === "on" || b.sms_consent === "true";
  const { lead, isNew } = await captureEnquiry(org, {
    name: b.name,
    phone: b.phone,
    email: b.email,
    address: b.address,
    message: b.message,
    serviceType: b.service_type ?? null,
    source: b.source ?? "web_form",
    smsConsent: consent,
    consentText: consent ? b.consent_text ?? null : null,
    consentSource: consent ? `web_form:${b.page_url ?? req.headers.get("referer") ?? "unknown"}` : null,
  });

  // Send the acknowledgement and staff alert now instead of waiting for the next cron tick.
  after(() => runDueJobs().catch((e) => console.error("runDueJobs after enquiry", e)));
  return NextResponse.json({ ok: true, leadId: lead.id, duplicate: !isNew }, { headers: cors });
}
