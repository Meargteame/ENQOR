import { NextResponse, after } from "next/server";
import { z } from "zod";
import { captchaPasses } from "@/lib/http/captcha";
import { clientIp, withinRateLimit } from "@/lib/http/rate-limit";
import { SERVICE_TYPES } from "@/lib/types";
import { findOpenSlots } from "@/lib/workflows/booking";
import { slotDays } from "@/lib/workflows/booking-rules";
import { loadOrgByKey } from "@/lib/workflows/engine";
import { bookOnline, onlineBookingLive } from "@/lib/workflows/online-booking";
import { isTextableNumber, normalizeEmail, normalizePhone } from "@/lib/workflows/rules";
import { runDueJobs } from "@/lib/workflows/runner";
import { SAFETY_ADVICE } from "@/lib/workflows/safety";

// A visit takes a real place on the schedule, so the limits are tighter than for enquiries.
const IP_LIMIT_PER_HOUR = 8;
const FORM_LIMIT_PER_HOUR = 20;

const Body = z.object({
  key: z.string().min(8),
  starts_at: z.string().datetime(),
  ends_at: z.string().datetime(),
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(1).max(40),
  address: z.string().trim().min(5).max(300),
  email: z.string().max(200).optional().nullable(),
  message: z.string().max(4000).optional().nullable(),
  service_type: z.enum(SERVICE_TYPES).optional().nullable(),
  sms_consent: z.boolean().optional(),
  consent_text: z.string().max(1000).optional().nullable(),
  page_url: z.string().transform((u) => u.slice(0, 4000)).optional().nullable(),
  website: z.string().optional().nullable(), // honeypot
  captcha: z.string().max(2048).optional().nullable(),
});
const MISSING: Record<string, string> = { name: "Please add your name.", phone: "Please add your phone number.", address: "Please add the address we should come to.", starts_at: "Please pick a time.", ends_at: "Please pick a time." };
const no = (error: string, status = 400, more = {}) => NextResponse.json({ ok: false, error, ...more }, { status });

/** Books a visit from the hosted booking page. Same site only: there are no cross-origin headers here. */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return no(MISSING[String(parsed.error.issues[0]?.path[0])] ?? "Please check the form and try again.");
  const b = parsed.data;
  if (b.website) return NextResponse.json({ ok: true, result: "callback" }); // a bot
  const phone = normalizePhone(b.phone);
  if (!phone) return no("Please check the phone number.");
  if (!isTextableNumber(phone)) return no("Please enter a US or Canadian phone number.");
  if (b.email?.trim() && !normalizeEmail(b.email)) return no("Please check the email address, or leave it empty.");
  const tooMany = () => no("Too many bookings just now. Please call us instead, or try again later.", 429);
  if (!(await withinRateLimit(`book:ip:${clientIp(req)}`, IP_LIMIT_PER_HOUR, 3600))) return tooMany();
  if (!(await captchaPasses(b.captcha, clientIp(req)))) return no("Please complete the quick check above the button and try again.");
  const org = await loadOrgByKey(b.key);
  if (!org) return no("Unknown form key", 404);
  if (!onlineBookingLive(org)) return no("Online booking is closed right now. Please call us.", 409, { days: [] });
  if (!(await withinRateLimit(`book:org:${org.id}`, FORM_LIMIT_PER_HOUR, 3600))) return tooMany();

  const consent = b.sms_consent === true;
  const r = await bookOnline(
    org,
    {
      name: b.name,
      phone: b.phone,
      email: b.email,
      address: b.address,
      message: b.message,
      serviceType: b.service_type ?? null,
      smsConsent: consent,
      consentText: consent ? b.consent_text ?? null : null,
      consentSource: consent ? `booking_page:${(b.page_url ?? "unknown").slice(0, 500)}` : null,
      origin: { url: b.page_url ?? req.headers.get("referer") },
    },
    { startsAt: b.starts_at, endsAt: b.ends_at },
  );
  after(() => runDueJobs().catch((e) => console.error("runDueJobs after booking", e)));
  if (r.kind === "gone") return no("Sorry, that time has just gone. Please pick another one.", 409, { days: slotDays(await findOpenSlots(org), org.timezone) });
  return NextResponse.json({ ok: true, result: r.kind, ...(r.kind === "booked" ? { texts: r.texts, emailed: r.emailed } : {}), ...(r.kind === "danger" ? { advice: SAFETY_ADVICE } : {}) });
}
