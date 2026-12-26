import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PREFIXES = ["/features", "/pricing", "/trust", "/privacy", "/terms", "/sms-terms", "/refunds", "/login", "/auth", "/api", "/f/", "/widget.js", "/tour.mp4", "/tour-poster.jpg", "/_next", "/favicon", "/icon"];

/** Marketing pages served while the app isn't connected to Supabase yet. */
const LANDING_PATHS = ["/", "/features", "/pricing", "/trust", "/privacy", "/terms", "/sms-terms", "/refunds", "/login"];

export async function middleware(request: NextRequest) {
  // Landing-only mode: with no Supabase keys configured (e.g. the first Vercel deploy), serve the
  // marketing site only and send every app route back to the home page. Adding
  // NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY switches the full app back on.
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    const path = request.nextUrl.pathname;
    // APIs must fail loudly: a redirect to the home page returns 200 HTML, which an uptime monitor or
    // Twilio would read as "fine". Say what is wrong with a 503 instead.
    if (path.startsWith("/api/")) {
      return NextResponse.json(
        { status: "down", error: "Not configured: NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are missing from this build." },
        { status: 503, headers: { "cache-control": "no-store" } },
      );
    }
    const isAsset = path.startsWith("/_next") || path.startsWith("/icon") || path.startsWith("/favicon") || /\.[a-z0-9]+$/i.test(path);
    if (isAsset || LANDING_PATHS.includes(path.replace(/\/$/, "") || "/")) return NextResponse.next();
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isPublic = path === "/" || PUBLIC_PREFIXES.some((p) => path.startsWith(p));
  if (!data.user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
