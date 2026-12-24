import { requireUser } from "@/lib/auth";
import { isOperator } from "@/lib/ops";
import { listCompanies } from "@/lib/sales/data";
import { STAGE_LABEL, isStage } from "@/lib/sales/model";

export const dynamic = "force-dynamic";

const COLS = ["name", "owner_name", "email", "phone", "website", "city", "state", "reviews", "crm", "source", "stage", "next_date", "price", "tags", "notes", "lost_reason", "pilot_start", "pilot_end", "paid_since", "result", "created_at"] as const;

/** Formula-safe CSV cell: quotes everything, and stops Sheets treating =,+,-,@ as a formula. */
function cell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** Every company, or only one stage with ?stage= (Companies exports just the list it shows). */
export async function GET(req: Request) {
  const user = await requireUser();
  if (!isOperator(user.email)) return new Response("Not found", { status: 404 });
  const stage = new URL(req.url).searchParams.get("stage");
  const rows = (await listCompanies()).filter((c) => !isStage(stage) || c.stage === stage);
  const lines = [COLS.join(","), ...rows.map((c) => COLS.map((k) => cell(k === "stage" ? STAGE_LABEL[c.stage] : c[k])).join(","))];
  const day = new Date().toISOString().slice(0, 10);
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="enqor-${stage === "prospect" ? "to-contact" : "crm"}-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
