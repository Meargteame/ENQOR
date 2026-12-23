import { requireUser } from "@/lib/auth";
import { isOperator } from "@/lib/ops";
import { fetchPhoto } from "@/lib/sales/website";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/** A company's own picture, for the CRM only. Pages may load images from this site alone, so it's passed through. */
export async function GET(req: Request) {
  const user = await requireUser();
  if (!isOperator(user.email)) return new Response("Not found", { status: 404 });
  const img = await fetchPhoto(new URL(req.url).searchParams.get("u") ?? "");
  if (!img) return new Response("No picture", { status: 404, headers: { "Cache-Control": "private, max-age=3600" } });
  return new Response(new Uint8Array(img.body), {
    headers: { "Content-Type": img.type, "Content-Disposition": "inline", "Cache-Control": "private, max-age=604800" },
  });
}
