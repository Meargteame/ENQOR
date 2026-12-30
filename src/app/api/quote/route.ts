import { NextResponse, after } from "next/server";
import { z } from "zod";
import { UserError } from "@/lib/errors";
import { clientIp, withinRateLimit } from "@/lib/http/rate-limit";
import { QUOTE_TOKEN } from "@/lib/quote-page-rules";
import { acceptOnline, declineOnline, quoteByToken, quoteViewed } from "@/lib/workflows/quote-page";
import { runDueJobs } from "@/lib/workflows/runner";

const IP_LIMIT_PER_HOUR = 60;

const token = z.string().regex(QUOTE_TOKEN);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("view"), token }),
  z.object({ action: z.literal("accept"), token, option: z.number().int().min(0).max(2), name: z.string().trim().min(2).max(120) }),
  z.object({ action: z.literal("decline"), token, reason: z.enum(["price", "went_elsewhere", "timing", "other"]) }),
]);
const no = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
const CLOSED = {
  accepted: "This quote has already been accepted.",
  declined: "This quote is closed. Please call us if you’d like to go ahead.",
  expired: "This quote has expired. Please call us for a new one.",
  replaced: "This quote has been replaced by a newer one.",
  open: "Please try again.",
};

/** What the customer does on their quote's page. Same site only: there are no cross-origin headers here. */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return no(parsed.error.issues[0]?.path[0] === "name" ? "Please type your full name." : "Please check the page and try again.");
  const b = parsed.data;
  if (!(await withinRateLimit(`quote:ip:${clientIp(req)}`, IP_LIMIT_PER_HOUR, 3600))) return no("Too many tries just now. Please call us instead, or try again later.", 429);
  if (b.action === "view") {
    const p = await quoteByToken(b.token);
    if (p) await quoteViewed(p);
    return NextResponse.json({ ok: true });
  }
  try {
    const r = b.action === "accept" ? await acceptOnline(b.token, b.option, b.name) : await declineOnline(b.token, b.reason);
    if (!r) return no("We can’t find this quote. Please call us.", 404);
    if (!r.ok) return no(CLOSED[r.state], 409);
  } catch (e) {
    if (e instanceof UserError) return no(e.message);
    throw e;
  }
  after(() => runDueJobs().catch((e) => console.error("runDueJobs after a quote answer", e)));
  return NextResponse.json({ ok: true });
}
