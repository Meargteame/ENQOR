import "server-only";
import { CHUNK, MAX_ROWS, cleanRow, fill, nameKey, type ImportRow } from "@/lib/customer-import-rules";
import { UserError } from "@/lib/errors";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Customer } from "@/lib/types";

export type CustomerImport = { id: string; file_name: string; rows: number; added: number; updated: number; done_at: string | null; undone_at: string | null; created_at: string };

/** Earlier imports, newest first. Null before the owner has run the migration: the import is hidden until then. */
export async function customerImports(orgId: string): Promise<CustomerImport[] | null> {
  const res = await adminDb().from("customer_imports").select("*").eq("org_id", orgId).order("created_at", { ascending: false }).limit(20);
  if (res.error && (res.error.code === "42P01" || res.error.code === "PGRST205")) return null;
  return (must(res, "earlier imports") ?? []) as CustomerImport[];
}

export async function startImport(orgId: string, userId: string, fileName: string, rows: number): Promise<string> {
  if (!Number.isInteger(rows) || rows < 1 || rows > MAX_ROWS) throw new UserError(`A file can have up to ${MAX_ROWS.toLocaleString("en-US")} customers.`);
  const row = must(await adminDb().from("customer_imports").insert({ org_id: orgId, created_by: userId, file_name: fileName.slice(0, 120) || "File", rows }).select("id").single(), "the import") as { id: string };
  return row.id;
}

/**
 * Adds one batch. Someone already in ENQOR (same phone, or same email) only gets details they were missing,
 * so sending a batch twice, or importing the same file again, changes nothing.
 */
export async function importChunk(orgId: string, importId: string, raw: unknown[], consentBy: string | null): Promise<{ added: number; updated: number }> {
  if (!Array.isArray(raw) || raw.length > CHUNK) throw new UserError("That's too many customers at once.");
  const db = adminDb();
  const job = must(await db.from("customer_imports").select("*").eq("org_id", orgId).eq("id", importId).maybeSingle(), "the import") as CustomerImport | null;
  if (!job || job.undone_at || job.done_at) throw new UserError("That import is finished. Start again with the file.");
  const rows = raw.map((r) => (r && typeof r === "object" ? cleanRow(r as ImportRow) : null)).filter((r): r is ImportRow => Boolean(r));

  const find = async (col: "phone" | "email" | "name", values: Array<string | null>) => {
    const list = [...new Set(values.filter((v): v is string => Boolean(v)))];
    const parts = Array.from({ length: Math.ceil(list.length / 50) }, (_, i) => list.slice(i * 50, i * 50 + 50)); // they travel in the address of the request
    const found = await Promise.all(parts.map((p) => db.from("customers").select("*").eq("org_id", orgId).in(col, p).order("created_at", { ascending: true })));
    return found.flatMap((r) => (must(r, "customers") ?? []) as Customer[]);
  };
  const [phones, emails, names] = await Promise.all([
    find("phone", rows.map((r) => r.phone)),
    find("email", rows.map((r) => r.email)),
    find("name", rows.map((r) => (r.phone || r.email ? null : r.name))),
  ]);
  const now = new Date().toISOString();
  const consent = (r: ImportRow) => (r.textOk && r.phone && consentBy ? { marketing_ok_at: now, marketing_ok_source: `${job.file_name}: marked as agreed to marketing texts, confirmed by ${consentBy}` } : {});
  const fresh: Array<Record<string, unknown>> = [];
  const patches = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const known = phones.find((c) => c.phone === r.phone) ?? emails.find((c) => c.email === r.email) ?? (r.phone || r.email ? undefined : names.find((c) => nameKey(c) === nameKey(r)));
    if (!known) {
      // Every row has the same columns, or the database would refuse the batch.
      const c = consent(r);
      fresh.push({ org_id: orgId, import_id: importId, name: r.name, phone: r.phone, email: r.email, address: r.address, equipment: r.equipment, notes: r.notes, last_service_on: r.lastService, marketing_ok_at: c.marketing_ok_at ?? null, marketing_ok_source: c.marketing_ok_source ?? null });
      continue;
    }
    const { lastService, ...add } = fill({ ...known, lastService: known.last_service_on ?? null }, r);
    // A yes is for the number it was given with.
    const ok = !known.marketing_ok_at && (known.phone ?? r.phone) === r.phone ? consent(r) : {};
    const patch = { ...add, ...(lastService ? { last_service_on: lastService } : {}), ...ok };
    if (Object.keys(patch).length) patches.set(known.id, { ...patches.get(known.id), ...patch });
  }
  if (fresh.length) {
    const { error } = await db.from("customers").insert(fresh);
    if (error) throw new Error(`Could not add the customers: ${error.message}`);
  }
  const list = [...patches];
  for (let i = 0; i < list.length; i += 10) {
    const done = await Promise.all(list.slice(i, i + 10).map(([id, p]) => db.from("customers").update(p).eq("id", id).eq("org_id", orgId)));
    const bad = done.find((d) => d.error);
    if (bad?.error) throw new Error(`Could not update a customer: ${bad.error.message}`);
  }
  const { error } = await db.from("customer_imports").update({ added: job.added + fresh.length, updated: job.updated + patches.size }).eq("id", importId).eq("org_id", orgId);
  if (error) throw new Error(`Could not save the import: ${error.message}`);
  return { added: fresh.length, updated: patches.size };
}

export async function finishImport(orgId: string, importId: string): Promise<CustomerImport | null> {
  const db = adminDb();
  must(await db.from("customer_imports").update({ done_at: new Date().toISOString() }).eq("id", importId).eq("org_id", orgId), "the import");
  return must(await db.from("customer_imports").select("*").eq("id", importId).eq("org_id", orgId).maybeSingle(), "the import") as CustomerImport | null;
}

/** Takes out the customers an import added, except any who have been in touch or were edited since. */
export async function undoImport(orgId: string, importId: string): Promise<number> {
  return Number(must(await adminDb().rpc("undo_customer_import", { p_org: orgId, p_import: importId }), "the import") ?? 0);
}
