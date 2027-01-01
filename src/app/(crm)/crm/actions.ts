"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { FIRST_GOAL } from "@/lib/sales/daily";
import { MAX_GOAL, isOptedOut } from "@/lib/sales/model";
import { operatorEmails, requireOperator } from "@/lib/ops";
import { sendEmail } from "@/lib/integrations/email";
import * as data from "@/lib/sales/data";
import { buildDigest } from "@/lib/sales/digest";
import { listSource, mergeNotes, notesFromLinks } from "@/lib/sales/contact";
import { readWebsite } from "@/lib/sales/website";
import { OFFER, firstInvoice, usd } from "@/lib/offer";
import { env } from "@/lib/env";
import { userDb } from "@/lib/supabase/server";
import { openClientSetup } from "@/lib/onboarding/open-client";
import { advanceSetup } from "@/lib/onboarding/provision";
import { reopenForm, retrySetup } from "@/lib/onboarding/store";
import { EDITABLE, QUICK_LOGS, SETUP_STEPS, addDays, cleanInput, localDate, csvToCompanies, isStage, type Company, type CompanyInput, type QuickLog } from "@/lib/sales/model";

export type FormResult = { ok?: boolean; text?: string; at?: number };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const done = () => revalidatePath("/crm", "layout");
const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

function companyFields(fd: FormData) {
  const v: Record<string, unknown> = {};
  for (const k of EDITABLE) if (fd.has(k)) v[k] = fd.get(k);
  if (fd.has("stage")) v.stage = fd.get("stage");
  return cleanInput(v);
}

const NO_MORE = "asked for no more emails, so ENQOR won't add or email it again.";

// ---------------------------------------------------------------------------
// Companies
// ---------------------------------------------------------------------------
export async function createCompanyAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const op = await requireOperator();
  const input = companyFields(fd);
  if (!input.name) return { ok: false, text: "Company name is required.", at: Date.now() };
  const never = await data.findOptedOut(input);
  if (never) return { ok: false, text: `“${never.name}” ${NO_MORE}`, at: Date.now() };
  const dupe = await data.findDuplicate(input);
  if (dupe && fd.get("confirm_dupe") !== "1") return { ok: false, text: `“${dupe.name}” is already in your CRM (same name or email).`, at: Date.now() };
  const id = await data.createCompany(input, op.email);
  done();
  redirect(`/crm/companies/${id}`);
}

export async function updateCompanyAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  await requireOperator();
  const id = str(fd, "id");
  if (!isId(id)) return { ok: false, text: "Unknown company.", at: Date.now() };
  const input = companyFields(fd);
  if (!input.name) return { ok: false, text: "Company name is required.", at: Date.now() };
  const [now, never] = [await data.getCompany(id), await data.findOptedOut(input, id)];
  if (now && isOptedOut(now)) return { ok: false, text: "They asked for no more emails, so their details stay as they are.", at: Date.now() };
  if (never) return { ok: false, text: `“${never.name}” ${NO_MORE}`, at: Date.now() };
  const dupe = await data.findDuplicate(input, id);
  if (dupe) return { ok: false, text: `“${dupe.name}” already has that name or email.`, at: Date.now() };
  delete input.stage;
  await data.updateCompany(id, input as Partial<Company>);
  done();
  return { ok: true, text: "Saved.", at: Date.now() };
}

export async function stageAction(fd: FormData) {
  const op = await requireOperator();
  const id = str(fd, "id"), stage = str(fd, "stage");
  if (!isId(id) || !isStage(stage)) return;
  await data.changeStage(id, stage, op.email, stage === "lost" ? { lost_reason: str(fd, "lost_reason") || null } : {});
  done();
}

/** Drag and drop on the pipeline board. */
export async function moveStageAction(id: string, stage: string) {
  const op = await requireOperator();
  if (!isId(id) || !isStage(stage)) return;
  await data.changeStage(id, stage, op.email);
  done();
}

export async function nextDateAction(fd: FormData) {
  await requireOperator();
  const id = str(fd, "id"), d = str(fd, "next_date");
  if (!isId(id) || (d && !/^\d{4}-\d{2}-\d{2}$/.test(d))) return;
  await data.updateCompany(id, { next_date: d || null });
  done();
}

export async function quickLogAction(fd: FormData) {
  const op = await requireOperator();
  const id = str(fd, "id"), type = str(fd, "type") as QuickLog;
  if (!isId(id) || !(QUICK_LOGS as readonly string[]).includes(type)) return;
  await data.quickLog(id, type, op.email, str(fd, "body") || null);
  done();
}

export async function noteAction(fd: FormData) {
  const op = await requireOperator();
  const id = str(fd, "id"), body = str(fd, "body");
  if (!isId(id) || !body) return;
  await data.logActivity(id, "note", body, op.email);
  await data.updateCompany(id, {});
  done();
}

export async function pilotAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const op = await requireOperator();
  const id = str(fd, "id");
  if (!isId(id)) return { ok: false, text: "Unknown company.", at: Date.now() };
  const before = await data.getCompany(id);
  const date = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(str(fd, k)) ? str(fd, k) : null);
  const num = (k: string) => (str(fd, k) === "" || !Number.isFinite(Number(str(fd, k))) || Number(str(fd, k)) < 0 ? null : Number(str(fd, k)));
  const patch: Partial<Company> = {
    pilot_start: date("pilot_start"), pilot_end: date("pilot_end"), baseline_missed: num("baseline_missed"),
    job_value: num("job_value"), result: str(fd, "result").slice(0, 1000) || null, price: num("price"), paid_since: date("paid_since"),
  };
  await data.updateCompany(id, patch);
  if (patch.result && patch.result !== before?.result) await data.logActivity(id, "result", patch.result, op.email);
  done();
  return { ok: true, text: "Saved.", at: Date.now() };
}

export async function setupStepAction(id: string, step: string, on: boolean) {
  const op = await requireOperator();
  const label = SETUP_STEPS.find(([k]) => k === step)?.[1];
  if (!isId(id) || !label) return;
  const c = await data.getCompany(id);
  if (!c) return;
  const today = new Date().toISOString().slice(0, 10);
  await data.updateCompany(id, {
    setup: { ...c.setup, [step]: on },
    // The first month of texting, and the refund promise, count from the day texting goes live.
    ...(step === "texton" && on && !c.pilot_start ? { pilot_start: today, pilot_end: addDays(today, OFFER.guaranteeDays) } : {}),
  });
  if (on) await data.logActivity(id, "setup", label, op.email);
  done();
}

export async function linkOrgAction(fd: FormData) {
  await requireOperator();
  const id = str(fd, "id"), org = str(fd, "org_id");
  if (!isId(id) || (org && !isId(org))) return;
  await data.updateCompany(id, { org_id: org || null });
  done();
}

/** First payment received: opens the client's account, sends them the form and lets the phone setup spend. */
export async function openClientAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const op = await requireOperator();
  const id = str(fd, "id"), paidOn = str(fd, "paid_on");
  if (!isId(id)) return { ok: false, text: "Unknown company.", at: Date.now() };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return { ok: false, text: "Enter the day the payment arrived.", at: Date.now() };
  if (fd.get("arrived") !== "1") return { ok: false, text: "Tick that the money has arrived first.", at: Date.now() };
  try {
    const { emailed } = await openClientSetup(id, paidOn, op, async (name) => {
      const { data: org, error } = await (await userDb()).rpc("create_organization", { p_name: name, p_timezone: "America/New_York" });
      if (error || !org) throw new Error(error?.message ?? "Couldn't open the account.");
      return String(org);
    });
    done();
    return { ok: true, text: emailed ? "Done. Their setup form is on its way by email." : "Their account is open, but the email didn't go out. Press again to resend it.", at: Date.now() };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : "That didn't work. Try again.", at: Date.now() };
  }
}

/** Marked by hand, so it works with any way of paying: the invoice is out, now wait for the money. */
export async function invoiceSentAction(fd: FormData) {
  const op = await requireOperator();
  const id = str(fd, "id");
  const c = isId(id) ? await data.getCompany(id) : null;
  if (!c || c.paid_since) return;
  const s = await data.getSettings();
  await data.updateCompany(id, { setup: { ...c.setup, invoiced: true }, next_date: addDays(localDate(new Date(), s.timezone), 3) });
  const bill = firstInvoice(c);
  await data.logActivity(id, "setup", `Invoice sent for ${bill.covers}, ${usd(bill.amount)}`, op.email);
  done();
}

export async function retrySetupAction(fd: FormData) {
  await requireOperator();
  const org = str(fd, "org_id");
  if (!isId(org)) return;
  await retrySetup(org);
  await advanceSetup(org);
  done();
}

/** Opens the client's form again, filled in, because carriers couldn't match their details. */
export async function reopenFormAction(fd: FormData) {
  const op = await requireOperator();
  const id = str(fd, "id");
  const c = isId(id) ? await data.getCompany(id) : null;
  if (!c?.org_id) return;
  await reopenForm(c.org_id);
  if (c.email) {
    await sendEmail({
      to: c.email,
      replyTo: op.email,
      subject: `Please check your business details for ${c.name}`,
      text: `Hi,\n\nUS phone carriers couldn't match some of your business details. Your form is open again, filled in. Please check the legal name, address and EIN against your IRS letter, then send it once more:\n${env.baseUrl()}/setup\n\nMissed calls and voicemails are still caught in the meantime.\n\nENQOR`,
    }).catch(() => undefined);
  }
  await data.logActivity(id, "setup", "Asked the client to check their details", op.email);
  done();
}

export async function deleteCompanyAction(fd: FormData) {
  await requireOperator();
  const id = str(fd, "id");
  const c = await data.getCompany(id);
  // Deleting it would let it be found and emailed again.
  if (c && isOptedOut(c)) return;
  if (c) await data.deleteCompany(id);
  done();
  // Back to the list it was on.
  redirect(c && c.stage !== "prospect" ? "/crm/pipeline" : "/crm/companies");
}

/** "I sent it" from the email box: logs the right kind of email with the template's name. */
export async function logSentAction(id: string, kind: "email" | "followup", templateName: string) {
  const op = await requireOperator();
  if (!isId(id) || (kind !== "email" && kind !== "followup")) return;
  await data.quickLog(id, kind, op.email, templateName ? `Template: ${templateName.slice(0, 120)}` : null);
  done();
}

// ---------------------------------------------------------------------------
// Find companies
// ---------------------------------------------------------------------------
const PLACE_KEYS = ["place_id", "name", "phone", "website", "email", "city", "state", "reviews"] as const;
function placeInput(v: Record<string, unknown>) {
  const link = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : null);
  return cleanInput({ ...Object.fromEntries(PLACE_KEYS.map((k) => [k, v[k]])), source: listSource(link("list")), tags: link("list"), notes: notesFromLinks({ form: link("form"), whatsapp: link("whatsapp"), facebook: link("facebook"), instagram: link("instagram"), photo: link("photo"), open24: v.open24 === true }) });
}
/**
 * Fills in email, phone, contact form, socials and picture from each company's own website, 6 at a
 * time. Stops in good time for the page: the rest are still added, and can be read from their page.
 */
async function withWebsite(rows: CompanyInput[], skip: (i: number) => boolean = () => false): Promise<CompanyInput[]> {
  const out = [...rows];
  const stop = Date.now() + 35_000;
  for (let i = 0; i < out.length; i += 6) {
    await Promise.all(out.slice(i, i + 6).map(async (r, j) => {
      if (!r.website || skip(i + j) || Date.now() > stop) return;
      const s = await readWebsite(r.website);
      if (s.ok) out[i + j] = { ...r, email: s.email ?? r.email, phone: r.phone ?? s.phone, notes: mergeNotes(r.notes, s) };
    }));
  }
  return out;
}

/** Adds one company or a page of them (skips ones already in the CRM). */
export async function addAllPlacesAction(fd: FormData) {
  const op = await requireOperator();
  let list: unknown;
  try { list = JSON.parse(String(fd.get("places") ?? "[]")); } catch { return; }
  if (!Array.isArray(list)) return;
  const found = list.slice(0, 100).map((p) => ({ input: placeInput(p as Record<string, unknown>), read: (p as Record<string, unknown>)?.read === true })).filter((f) => f.input.name);
  await data.importCompanies(await withWebsite(found.map((f) => f.input), (i) => found[i].read), op.email);
  done();
}

/** Company page: read their website now. Never overwrites what is already filled in. */
export async function findEmailAction(fd: FormData) {
  await requireOperator();
  const id = str(fd, "id");
  if (!isId(id)) return;
  const c = await data.getCompany(id);
  if (!c?.website) return;
  const s = await readWebsite(c.website);
  const notes = s.ok ? mergeNotes(c.notes, s) : c.notes;
  const patch: Partial<Company> = { ...(s.email && !c.email ? { email: s.email } : {}), ...(s.phone && !c.phone ? { phone: s.phone } : {}), ...(notes !== c.notes ? { notes } : {}) };
  if (Object.keys(patch).length) await data.updateCompany(id, patch);
  if (!s.ok) await data.logActivity(id, "note", "Their website couldn't be read. Open it to look for an email, or call them.", null);
  else if (!s.email && !c.email) await data.logActivity(id, "note", s.form ? "No email on their website, but there's a contact form. The link is at the top of this page." : "No email or contact form found on their website. Try their Facebook page or call them.", null);
  done();
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------
export async function saveTemplateAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  await requireOperator();
  const id = str(fd, "id");
  await data.saveTemplate({ id: isId(id) ? id : undefined, name: str(fd, "name"), subject: str(fd, "subject"), body: String(fd.get("body") ?? "") });
  done();
  return { ok: true, text: "Saved.", at: Date.now() };
}
export async function newTemplateAction() {
  await requireOperator();
  await data.saveTemplate({ name: "New template", subject: "", body: "" });
  done();
}
export async function currentOfferAction() {
  await requireOperator();
  await data.applyCurrentOffer();
  done();
}
export async function deleteTemplateAction(fd: FormData) {
  await requireOperator();
  const id = str(fd, "id");
  if (isId(id)) await data.deleteTemplate(id);
  done();
}

// ---------------------------------------------------------------------------
// My tasks
// ---------------------------------------------------------------------------
export async function toggleTaskAction(id: string, on: boolean) {
  await requireOperator();
  if (isId(id)) await data.setTaskDone(id, on);
  done();
}
export async function taskNoteAction(id: string, note: string) {
  await requireOperator();
  if (isId(id)) await data.setTaskNote(id, note);
  done();
}
export async function addTaskAction(fd: FormData) {
  await requireOperator();
  const title = str(fd, "title");
  if (title) await data.addTask(title);
  done();
}
export async function deleteTaskAction(fd: FormData) {
  await requireOperator();
  const id = str(fd, "id");
  if (isId(id)) await data.deleteTask(id);
  done();
}

// ---------------------------------------------------------------------------
// Settings, import, test email
// ---------------------------------------------------------------------------
export async function settingsAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  await requireOperator();
  const int = (k: string, lo: number, hi: number, d: number) => {
    const n = Math.round(Number(str(fd, k)));
    return Number.isFinite(n) && n >= lo && n <= hi ? n : d;
  };
  const tz = str(fd, "timezone");
  let tzOk = true;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); } catch { tzOk = false; }
  if (!tz || !tzOk) return { ok: false, text: "That timezone isn't recognised. Use a name like Africa/Addis_Ababa.", at: Date.now() };
  await data.updateSettings({
    your_name: str(fd, "your_name").slice(0, 120) || null,
    address: str(fd, "address").slice(0, 300) || null,
    youtube: str(fd, "youtube").slice(0, 300) || null,
    daily_goal: Math.min(MAX_GOAL, int("daily_goal", 1, 10_000, FIRST_GOAL)),
    followup_days: int("followup_days", 1, 60, 4),
    timezone: tz,
    morning_email: fd.get("morning_email") === "on",
    digest_hour: int("digest_hour", 0, 23, 7),
  });
  done();
  return { ok: true, text: "Saved.", at: Date.now() };
}

export async function importCsvAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const op = await requireOperator();
  const { rows, error } = csvToCompanies(String(fd.get("csv") ?? ""));
  if (error) return { ok: false, text: error, at: Date.now() };
  const r = await data.importCompanies(rows.slice(0, 5000), op.email);
  done();
  return { ok: true, text: `Imported ${r.added} compan${r.added === 1 ? "y" : "ies"}${r.skipped ? `, skipped ${r.skipped} already in your CRM` : ""}.`, at: Date.now() };
}

export async function importBackupAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const op = await requireOperator();
  let json: unknown;
  try { json = JSON.parse(String(fd.get("backup") ?? "")); } catch { return { ok: false, text: "That file isn't valid JSON.", at: Date.now() }; }
  const r = await data.importHtmlBackup(json, op.email);
  if (r.error) return { ok: false, text: r.error, at: Date.now() };
  done();
  return { ok: true, text: `Brought in ${r.added} compan${r.added === 1 ? "y" : "ies"}, ${r.activities} timeline entries and ${r.templates} template${r.templates === 1 ? "" : "s"}${r.skipped ? `. Skipped ${r.skipped} already here` : ""}.`, at: Date.now() };
}

export async function testDigestAction(...args: [FormResult, FormData]): Promise<FormResult> {
  void args;
  await requireOperator();
  const to = operatorEmails();
  const mail = await buildDigest();
  if (!to.length || !mail) return { ok: false, text: "No operator email is set (OPS_ADMIN_EMAILS).", at: Date.now() };
  try {
    for (const addr of to) await sendEmail({ to: addr, subject: `[Test] ${mail.subject}`, text: mail.text });
  } catch (e) {
    return { ok: false, text: `Sending failed: ${e instanceof Error ? e.message : String(e)}`, at: Date.now() };
  }
  return { ok: true, text: `Sent to ${to.join(", ")}.`, at: Date.now() };
}
