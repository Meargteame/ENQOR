import { requireUser } from "@/lib/auth";
import { isOperator } from "@/lib/ops";
import { prepareExisting, prepareFromList } from "@/lib/sales/outreach";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Writes the next few emails while the operator reads the one on screen. `ids` are in the CRM; `from` goes on along the company list. */
export async function GET(req: Request) {
  const user = await requireUser();
  if (!isOperator(user.email)) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const ids = (q.get("ids") ?? "").split(",").filter((s) => /^[0-9a-f-]{36}$/i.test(s)).slice(0, 5);
  const out = ids.length
    ? { ready: (await Promise.all(ids.map((id) => prepareExisting(id).catch(() => null)))).filter((p) => p !== null), next: null }
    : await prepareFromList(Number(q.get("from")));
  return Response.json(out, { headers: { "Cache-Control": "no-store" } });
}
