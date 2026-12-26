"use server";
import { headers } from "next/headers";
import { operatorEmails } from "@/lib/ops";
import { sendEmail } from "@/lib/integrations/email";
import { withinRateLimit } from "@/lib/http/rate-limit";
import { createCompany, findDuplicate, logActivity, updateCompany } from "@/lib/sales/data";
import { captureError } from "@/lib/monitoring";

export type CallRequestState = { ok?: boolean; error?: string };

const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max);

/**
 * "Book a 15-minute setup call" on the home page: the request lands in the operator's sales CRM as
 * a company marked Replied (due today), and the operator gets an email. No account is created.
 */
export async function requestSetupCall(_prev: CallRequestState, fd: FormData): Promise<CallRequestState> {
  // Bots fill every field; people never see this one.
  if (clean(fd.get("website_url"), 10)) return { ok: true };
  const name = clean(fd.get("name"), 120);
  const company = clean(fd.get("company"), 200);
  const email = clean(fd.get("email"), 200).toLowerCase();
  const phone = clean(fd.get("phone"), 40);
  const when = clean(fd.get("when"), 300);
  if (!name || !company) return { error: "Please add your name and your company." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Please add an email address we can reply to." };

  const ip = ((await headers()).get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (!(await withinRateLimit(`setup-call:${ip}`, 5, 3600))) return { error: "Too many requests from here. Please try again in an hour." };

  try {
    const today = new Date().toISOString().slice(0, 10);
    const note = `Asked for a setup call on enqor.site.${phone ? ` Phone: ${phone}.` : ""}${when ? ` Best time: ${when}.` : ""}`;
    const dupe = await findDuplicate({ name: company, email });
    const id = dupe?.id ?? (await createCompany({ name: company, owner_name: name, email, phone: phone || null, source: "Website", stage: "replied", next_date: today }, "website"));
    if (dupe) await updateCompany(id, { stage: "replied", next_date: today });
    await logActivity(id, "reply", note, "website");
    const text = `${name} from ${company} asked for a setup call.\n\nEmail: ${email}\n${phone ? `Phone: ${phone}\n` : ""}${when ? `Best time: ${when}\n` : ""}\nReply within a day. It's in your CRM under Today.`;
    await Promise.all(operatorEmails().map((to) => sendEmail({ to, replyTo: email, subject: `Setup call request: ${company}`, text }).catch(() => null)));
  } catch (e) {
    await captureError(e, { kind: "server", route: "/ (setup call)" });
    return { error: "Something went wrong on our side. Please try again in a minute." };
  }
  return { ok: true };
}
