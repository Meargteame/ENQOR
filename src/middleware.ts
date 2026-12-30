import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { whoIsSignedIn } from "@/lib/sign-in";

const PUBLIC_PREFIXES = ["/features", "/pricing", "/trust", "/privacy", "/terms", "/sms-terms", "/refunds", "/login", "/auth", "/api", "/f/", "/q/", "/widget.js", "/tour.mp4", "/tour-poster.jpg", "/_next", "/favicon", "/icon", "/apple-icon", "/manifest.webmanifest", "/sw.js"];

/** Marketing pages served while the app isn't connected to Supabase yet. */
const LANDING_PATHS = ["/", "/features", "/pricing", "/trust", "/privacy", "/terms", "/sms-terms", "/refunds", "/login"];

const TRY_AGAIN = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="4"><title>One moment</title></head>
<body style="font:16px/1.5 system-ui,sans-serif;color:#1a1a1a;max-width:32rem;margin:20vh auto;padding:0 1.25rem"><h1 style="font-size:1.5rem;font-weight:500">One moment</h1><p>ENQOR couldn't check your sign-in just now. You're still signed in, and this page tries again every few seconds.</p></body></html>`;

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

  const { user, unsure } = await whoIsSignedIn(supabase.auth);
  const path = request.nextUrl.pathname;
  const isPublic = path === "/" || PUBLIC_PREFIXES.some((p) => path.startsWith(p));
  if (unsure && !isPublic) {
    // Nobody gets in unchecked, but they aren't signed out either: the page tries again by itself.
    return new NextResponse(TRY_AGAIN, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "retry-after": "4", "cache-control": "no-store" } });
  }
  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
