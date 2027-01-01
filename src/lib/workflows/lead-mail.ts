import "server-only";
import { assertFeature, hasFeature } from "@/lib/plan-gates";
import { randomInt } from "node:crypto";
import { adNumbers } from "@/lib/ad-sources";
import { UserError } from "@/lib/errors";
import type { InboundMail } from "@/lib/integrations/inbound-mail";
import { SITES, readLeadMail, type ReadMail, type Site } from "@/lib/lead-mail-rules";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Lead, Organization } from "@/lib/types";
import { isOwnLine } from "./call-screening";
import { captureEnquiry, loadLead, loadOrg, onCustomerReply } from "./engine";

const DAY = 86_400_000;
/** Emails that never became a lead hold strangers' details, so they aren't kept for long. */
export const KEEP_DAYS = 30;

export type Mailbox = { org_id: string; token: string; text_back: boolean };
export type LeadMail = {
  id: string; org_id: string; provider_id: string; site: Site | null; outcome: "new" | "lead" | "reply" | "aside" | "confirm";
  sender: string; subject: string | null; body: string; link: string | null; code: string | null; lead_id: string | null; created_at: string;
};

/** The tables arrive with a migration the owner runs by hand; until then lead emails are simply off. */
const notThereYet = (e: { code?: string } | null) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205"));

/** Where this app receives email, e.g. in.enqor.site. Null until the owner has set it up. */
export const mailDomain = () => process.env.INBOUND_EMAIL_DOMAIN?.trim().toLowerCase() || null;
export const mailboxAddress = (box: Pick<Mailbox, "token">) => (mailDomain() ? `leads-${box.token}@${mailDomain()}` : null);

/** This business's address, made the first time it's asked for. Null before the migration. */
export async function mailboxOf(orgId: string): Promise<Mailbox | null> {
  const db = adminDb();
  const res = await db.from("lead_mailboxes").select("*").eq("org_id", orgId).maybeSingle();
  if (notThereYet(res.error)) return null;
  const box = must(res, "the lead email address") as Mailbox | null;
  if (box) return box;
  const token = Array.from({ length: 12 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[randomInt(31)]).join("");
  const made = await db.from("lead_mailboxes").upsert({ org_id: orgId, token }, { onConflict: "org_id", ignoreDuplicates: true }).select("*");
  if (made.error) throw new Error(`Could not create the lead email address: ${made.error.message}`);
  if (made.data?.length) return made.data[0] as Mailbox;
  // Someone else made it a moment ago. Asked differently from above: Next answers a repeated read from memory.
  return ((must(await db.from("lead_mailboxes").select("*").eq("org_id", orgId).limit(1), "the lead email address") as Mailbox[] | null) ?? [])[0] ?? null;
}

export async function setTextBack(orgId: string, on: boolean) {
  const { error } = await adminDb().from("lead_mailboxes").update({ text_back: on }).eq("org_id", orgId);
  if (error) throw new Error(`Could not save: ${error.message}`);
}

/** The business an email was sent to, from its private address. */
export async function mailboxFor(recipients: string[]): Promise<Mailbox | null> {
  const tokens = [...new Set(recipients.flatMap((r) => [...r.toLowerCase().matchAll(/\bleads-([a-z0-9]{12})@/g)].map((m) => m[1]!)))];
  if (!tokens.length) return null;
  const res = await adminDb().from("lead_mailboxes").select("*").in("token", tokens).limit(1);
  if (notThereYet(res.error)) return null;
  return ((must(res, "the lead email address") as Mailbox[] | null) ?? [])[0] ?? null;
}

async function read(org: Organization, mail: { from: string; subject: string | null; text: string; html?: string | null }): Promise<ReadMail> {
  const ads = new Set(((await adNumbers(org.id)) ?? []).map((n) => n.phone));
  return readLeadMail(mail, (phone) => ads.has(phone) || isOwnLine(org, phone));
}

/** An email arrived at a business's lead address. Fails loudly, so the provider sends it again. */
export async function handleLeadMail(box: Mailbox, mail: InboundMail): Promise<{ outcome: LeadMail["outcome"]; lead: Lead | null; duplicate: boolean }> {
  const org = await loadOrg(box.org_id);
  // Not on their plan any more: accepted, so the provider stops sending it, and left alone.
  if (!hasFeature(org, "leadEmails")) return { outcome: "aside", lead: null, duplicate: false };
  const db = adminDb();
  const r = await read(org, mail);
  const row = { org_id: org.id, provider_id: mail.messageId.slice(0, 500), site: r.site, sender: r.sender, subject: r.subject, body: r.text, link: r.link, code: r.code };
  const saved = await db.from("lead_mails").upsert(row, { onConflict: "org_id,provider_id", ignoreDuplicates: true });
  if (saved.error) throw new Error(`Could not record the lead email: ${saved.error.message}`);
  const kept = must(await db.from("lead_mails").select("*").eq("org_id", org.id).eq("provider_id", row.provider_id).maybeSingle(), "the lead email") as LeadMail | null;
  if (!kept) throw new Error("Could not record the lead email.");
  // "new" means an earlier try stopped half way: finish it. Anything else was a repeat.
  if (kept.outcome !== "new") return { outcome: kept.outcome, lead: null, duplicate: true };

  const old = new Date(Date.now() - KEEP_DAYS * DAY).toISOString();
  await db.from("lead_mails").delete().eq("org_id", org.id).is("lead_id", null).lt("created_at", old);

  if (r.kind !== "lead") {
    await finish(kept.id, r.kind, null);
    return { outcome: r.kind, lead: null, duplicate: false };
  }
  return { ...(await toLead(org, box, kept, r)), duplicate: false };
}

async function finish(id: string, outcome: LeadMail["outcome"], leadId: string | null) {
  const { error } = await adminDb().from("lead_mails").update({ outcome, lead_id: leadId }).eq("id", id);
  if (error) throw new Error(`Could not update the lead email: ${error.message}`);
}

async function toLead(org: Organization, box: Mailbox, mail: LeadMail, r: ReadMail): Promise<{ outcome: "lead" | "reply"; lead: Lead }> {
  const known = await sameCustomer(org.id, r);
  if (known) {
    await adminDb().from("messages").upsert(
      { org_id: org.id, lead_id: known.id, direction: "inbound", channel: "email", audience: "customer", to_addr: org.name, from_addr: r.site ? SITES[r.site].name : r.sender, subject: r.subject, body: r.message ?? r.subject, status: "received", provider_id: `lead-mail:${mail.id}` },
      { onConflict: "provider_id", ignoreDuplicates: true },
    );
    await onCustomerReply(org, known, r.message ?? r.subject, "email", `lead-mail:${mail.id}`);
    await finish(mail.id, "reply", known.id);
    return { outcome: "reply", lead: known };
  }
  const site = r.site ? SITES[r.site].name : null;
  const consent = Boolean(box.text_back && site && r.phone);
  const { lead } = await captureEnquiry(org, {
    name: r.name,
    phone: r.phone,
    email: r.email,
    address: r.address,
    message: r.message,
    source: r.site ?? "other",
    smsConsent: consent,
    consentText: consent ? `The business states that customers who ask for a quote on ${site} agree to be contacted by text.` : null,
    consentSource: consent ? `lead_site:${r.site}` : null,
  });
  await finish(mail.id, "lead", lead.id);
  return { outcome: "lead", lead };
}

/** "Dana sent you a message": sites leave the number out, so match the name on an open lead from the same site. */
async function sameCustomer(orgId: string, r: ReadMail): Promise<Lead | null> {
  if (!r.followUp || !r.site || !r.name || r.phone || r.email) return null;
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const rows = (must(await adminDb().from("leads").select("*").eq("org_id", orgId).eq("source", r.site).gte("created_at", since), "earlier leads") ?? []) as Lead[];
  const same = rows.filter((l) => l.status !== "lost" && l.name?.toLowerCase() === r.name!.toLowerCase());
  return same.length === 1 ? same[0]! : null; // two people with one name: a new lead is safer than the wrong one
}

/** Latest emails for the setup page. */
export async function recentMails(orgId: string, limit = 25): Promise<LeadMail[]> {
  return (must(await adminDb().from("lead_mails").select("*").eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit), "the lead emails") ?? []) as LeadMail[];
}

const oneMail = async (orgId: string, id: string) => must(await adminDb().from("lead_mails").select("*").eq("org_id", orgId).eq("id", id).maybeSingle(), "the email") as LeadMail | null;

/** Someone looked at an email ENQOR set aside and says it is a lead. */
export async function makeLead(org: Organization, id: string): Promise<Lead> {
  assertFeature(org, "leadEmails");
  const mail = await oneMail(org.id, id);
  const box = await mailboxOf(org.id);
  if (!mail || !box) throw new UserError("That email isn't here any more.");
  if (mail.lead_id) return (await loadLead(mail.lead_id))!;
  return (await toLead(org, box, mail, await read(org, { from: mail.sender, subject: mail.subject, text: mail.body }))).lead;
}

export async function dismissMail(orgId: string, id: string) {
  const { error } = await adminDb().from("lead_mails").delete().eq("org_id", orgId).eq("id", id).is("lead_id", null);
  if (error) throw new Error(`Could not remove the email: ${error.message}`);
}

/** The first email behind a lead, for the lead page. Never throws: the page matters more. */
export async function mailBehind(orgId: string, leadId: string): Promise<Pick<LeadMail, "site" | "link" | "body" | "subject"> | null> {
  const { data, error } = await adminDb().from("lead_mails").select("site, link, body, subject, created_at").eq("org_id", orgId).eq("lead_id", leadId).order("created_at", { ascending: false }).limit(1);
  return error || !data?.length ? null : (data[0] as unknown as LeadMail);
}
