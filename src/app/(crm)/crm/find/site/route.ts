import { requireUser } from "@/lib/auth";
import { isOperator } from "@/lib/ops";
import { readWebsite } from "@/lib/sales/website";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

/** What one company's website says about reaching them. Called by the results list, a few at a time. */
export async function GET(req: Request) {
  const user = await requireUser();
  if (!isOperator(user.email)) return new Response("Not found", { status: 404 });
  const info = await readWebsite(new URL(req.url).searchParams.get("u"));
  return Response.json(info, { headers: { "Cache-Control": `private, max-age=${info.ok ? 86400 : 600}` } });
}
