import { NextResponse } from "next/server";
import { userDb } from "@/lib/supabase/server";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  // Supabase puts link problems (expired, already used) in the query string.
  if (!code || url.searchParams.get("error")) {
    return NextResponse.redirect(new URL("/login?link=failed", url.origin));
  }
  const db = await userDb();
  const { error } = await db.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL("/login?link=failed", url.origin));
  return NextResponse.redirect(new URL("/leads", url.origin));
}
