import "server-only";
import { randomUUID } from "node:crypto";
import { adminDb } from "@/lib/supabase/admin";
import { decryptSecret, encryptSecret } from "@/lib/integrations/crypto";
import type { SetupForm } from "./form";

/**
 * A client's setup: the form they filled in and how far the phone line has got. Kept in
 * integration_credentials under its own provider name, because that table is already encrypted at rest,
 * readable by the server only and deleted with the business. So it needs no database change.
 */
const PROVIDER = "setup";

export const STEP_ORDER = ["account", "number", "profile", "trust", "brand", "brand_wait", "service", "campaign", "campaign_wait", "done"] as const;
export type Step = (typeof STEP_ORDER)[number];

/** Everything created so far, so a step that's run twice finds what it made instead of making another. */
export type Made = Partial<
  Record<"account_sid" | "auth_token" | "number_sid" | "number" | "profile_sid" | "business_sid" | "person_sid" | "address_sid" | "document_sid" | "trust_sid" | "messaging_sid" | "brand_sid" | "service_sid" | "campaign_sid", string>
> & { profile_sent?: boolean; trust_sent?: boolean };

export type SetupState = {
  id: string;
  orgId: string;
  form: SetupForm;
  made: Made;
  step: Step;
  /** "running" moves by itself. "needs_you" waits for the operator. */
  status: "running" | "needs_you" | "done";
  /** Why it stopped, for the operator. */
  problem: string | null;
  tries: number;
  /** Not before this time (waiting for carriers, or after a passing error). */
  nextAt: string | null;
  submittedAt: string;
  /** The operator asked the client to check their details: the form is open again, filled in. */
  formOpen: boolean;
};

type Hints = Pick<SetupState, "step" | "status" | "tries" | "nextAt" | "submittedAt" | "formOpen">;
type Row = { id: string; org_id: string; secrets_enc: string; hints: Hints; last_error: string | null; last_checked_at: string | null };
const COLUMNS = "id, org_id, secrets_enc, hints, last_error, last_checked_at";

function fromRow(r: Row): SetupState {
  const { form, made } = JSON.parse(decryptSecret(r.secrets_enc)) as { form: SetupForm; made: Made };
  return { id: r.id, orgId: r.org_id, form, made, ...r.hints, problem: r.last_error };
}

const values = (s: Omit<SetupState, "id" | "orgId">) => ({
  secrets_enc: encryptSecret(JSON.stringify({ form: s.form, made: s.made })),
  hints: { step: s.step, status: s.status, tries: s.tries, nextAt: s.nextAt, submittedAt: s.submittedAt, formOpen: s.formOpen } satisfies Hints,
  // The table's own words: ok, failed or unchecked.
  status: s.status === "done" ? "ok" : s.status === "needs_you" ? "failed" : "unchecked",
  last_error: s.problem?.slice(0, 500) ?? null,
});

export async function loadSetup(orgId: string): Promise<SetupState | null> {
  const { data, error } = await adminDb().from("integration_credentials").select(COLUMNS).eq("org_id", orgId).eq("provider", PROVIDER).maybeSingle();
  if (error) throw new Error(`Could not read the setup: ${error.message}`);
  return data ? fromRow(data as Row) : null;
}

/** The first save, or a correction. A correction keeps what was already created. */
export async function submitSetup(orgId: string, form: SetupForm, userId: string | null): Promise<SetupState> {
  const before = await loadSetup(orgId);
  const next: Omit<SetupState, "id" | "orgId"> = {
    form,
    made: before?.made ?? {},
    step: before?.step ?? "account",
    status: "running",
    problem: null,
    tries: 0,
    nextAt: null,
    submittedAt: before?.submittedAt ?? new Date().toISOString(),
    formOpen: false,
  };
  const db = adminDb();
  const { error } = before
    ? await db.from("integration_credentials").update({ ...values(next), updated_by: userId }).eq("id", before.id)
    : await db.from("integration_credentials").insert({ id: randomUUID(), org_id: orgId, provider: PROVIDER, created_by: userId, updated_by: userId, last_checked_at: null, ...values(next) });
  if (error) throw new Error("Couldn't save the form. Please try again.");
  return (await loadSetup(orgId))!;
}

export async function saveSetup(s: SetupState): Promise<void> {
  const { error } = await adminDb().from("integration_credentials").update(values(s)).eq("id", s.id);
  if (error) throw new Error(`Could not save the setup: ${error.message}`);
}

/** The operator pressed "Try again" after fixing the cause in Twilio. */
export async function retrySetup(orgId: string): Promise<void> {
  const s = await loadSetup(orgId);
  if (s?.status === "needs_you") await saveSetup({ ...s, status: "running", problem: null, tries: 0, nextAt: null });
}

/**
 * Asks the client to correct their details. The account and number stay. What was sent to carriers with
 * the wrong details is left behind, and sent again from the corrected form.
 */
export async function reopenForm(orgId: string): Promise<void> {
  const s = await loadSetup(orgId);
  if (!s || s.status === "done") return;
  const { account_sid, auth_token, number_sid, number } = s.made;
  await saveSetup({ ...s, made: { account_sid, auth_token, number_sid, number }, step: number_sid ? "profile" : "account", status: "needs_you", formOpen: true });
}

const LEASE_MS = 5 * 60_000;

/**
 * Takes a setup for this run only. Two runs at the same moment (the form and the every-minute job)
 * can't both hold it, so nothing is bought twice. A run that dies lets go after five minutes.
 */
export async function claimSetup(orgId: string, now = new Date()): Promise<SetupState | null> {
  const db = adminDb();
  const { data } = await db.from("integration_credentials").select(COLUMNS).eq("org_id", orgId).eq("provider", PROVIDER).maybeSingle();
  const row = data as Row | null;
  if (!row || row.hints.status !== "running") return null;
  if (row.hints.nextAt && Date.parse(row.hints.nextAt) > now.getTime()) return null;
  if (row.last_checked_at && Date.parse(row.last_checked_at) > now.getTime() - LEASE_MS) return null;
  const q = db.from("integration_credentials").update({ last_checked_at: now.toISOString() }).eq("id", row.id);
  const { data: won } = await (row.last_checked_at ? q.eq("last_checked_at", row.last_checked_at) : q.is("last_checked_at", null)).select("id");
  if (!won?.length) return null;
  // Read again now it's ours: the run before may have moved it on.
  return loadSetup(orgId);
}

export async function releaseSetup(id: string): Promise<void> {
  await adminDb().from("integration_credentials").update({ last_checked_at: null }).eq("id", id);
}

/** Businesses whose setup is still moving. */
export async function openSetups(): Promise<string[]> {
  const { data } = await adminDb().from("integration_credentials").select("org_id").eq("provider", PROVIDER).eq("hints->>status", "running");
  return ((data ?? []) as Array<{ org_id: string }>).map((r) => r.org_id);
}
