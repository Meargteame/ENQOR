import { NextResponse, after } from "next/server";
import { z } from "zod";
import { captureEnquiry, loadOrgByKey } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { SERVICE_TYPES, LEAD_SOURCES } from "@/lib/types";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const Body = z.object({
  key: z.string().min(8),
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

/** Public capture endpoint used by the hosted form and by embeds on the client's website. */
export async function POST(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  const raw = type.includes("application/json")
    ? await req.json().catch(() => ({}))
    : Object.fromEntries((await req.formData()).entries());
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid enquiry", issues: parsed.error.issues }, { status: 400, headers: cors });
  }
  const b = parsed.data;
  if (b.website) return NextResponse.json({ ok: true }, { headers: cors }); // bot: pretend success
  if (!b.phone && !b.email) {
    return NextResponse.json({ ok: false, error: "Please give a phone number or email." }, { status: 400, headers: cors });
  }
  const org = await loadOrgByKey(b.key);
  if (!org) return NextResponse.json({ ok: false, error: "Unknown form key" }, { status: 404, headers: cors });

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
