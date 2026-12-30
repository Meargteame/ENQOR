"use server";
import { revalidatePath } from "next/cache";
import { actorOf, logAudit } from "@/lib/audit";
import { requireMember } from "@/lib/auth";
import { finishImport, importChunk, startImport, undoImport } from "@/lib/customer-import";
import { UserError } from "@/lib/errors";

/** Errors come back as text, so the page can offer to carry on where it stopped. */
type Result<T> = ({ ok: true } & T) | { ok: false; error: string };
const guard = async <T extends object>(fn: () => Promise<T>): Promise<Result<T>> => {
  try {
    return { ok: true, ...(await fn()) };
  } catch (e) {
    if (!(e instanceof UserError)) console.error("customer import", e);
    return { ok: false, error: e instanceof UserError ? e.message : "Something went wrong on our side." };
  }
};

export async function startImportAction(fileName: string, rows: number) {
  const { org, user } = await requireMember({ can: "editCustomers" });
  return guard(async () => ({ id: await startImport(org.id, user.id, String(fileName), rows) }));
}

export async function importChunkAction(id: string, rows: unknown[], consent: boolean) {
  const { org, user, membership } = await requireMember({ can: "editCustomers" });
  return guard(() => importChunk(org.id, id, rows, consent === true ? membership.full_name || user.email || "a teammate" : null));
}

export async function finishImportAction(id: string) {
  const { org, user, membership } = await requireMember({ can: "editCustomers" });
  return guard(async () => {
    const done = await finishImport(org.id, id);
    if (done) {
      await logAudit({ orgId: org.id, actor: actorOf(user, membership), action: "customer.imported", targetType: "customer", targetId: id, summary: `Imported ${done.file_name}: ${done.added} added, ${done.updated} updated` });
    }
    revalidatePath("/customers", "layout");
    return { added: done?.added ?? 0, updated: done?.updated ?? 0 };
  });
}

export async function undoImportAction(id: string): Promise<void> {
  const { org, user, membership } = await requireMember({ can: "editCustomers" });
  const n = await undoImport(org.id, id);
  await logAudit({ orgId: org.id, actor: actorOf(user, membership), action: "customer.imported", targetType: "customer", targetId: id, summary: `Undid an import: ${n} ${n === 1 ? "customer" : "customers"} removed` });
  revalidatePath("/customers", "layout");
}
