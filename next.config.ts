import type { NextConfig } from "next";

// Security headers (FIX-LIST L-7).
//
// Content-Security-Policy: scripts, styles, fonts and requests only from this site, plus the
// Supabase project the browser signs in with. Inline scripts stay allowed because Next.js uses them
// for page data; blocking those needs per-request nonces, which would make every page dynamic.
// Even so, this stops scripts loaded from other sites, plugins, <base> hijacking, forms posting
// elsewhere, and framing. Pages can't be framed (clickjacking), except the public enquiry form,
// which a business may want to embed on its own website.
const supabaseOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return "";
  }
})();
const supabaseSocket = supabaseOrigin.replace(/^http/, "ws");
const isDev = process.env.NODE_ENV !== "production";

// The public form may show a Cloudflare Turnstile check (when TURNSTILE_* keys are set), which loads a
// script and a frame from challenges.cloudflare.com.
const TURNSTILE = "https://challenges.cloudflare.com";

const csp = (frameAncestors: string, captcha = false) =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}${captcha ? ` ${TURNSTILE}` : ""}`,
    `frame-src ${captcha ? TURNSTILE : "'none'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${supabaseOrigin} ${supabaseSocket} https://*.supabase.co wss://*.supabase.co${isDev ? " ws: http://localhost:*" : ""}`.replace(/\s+/g, " ").trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
  ].join("; ");

const common = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  // Lets two sessions build side by side without overwriting each other's output
  // (e.g. NEXT_DIST_DIR=.next-b npx next build && NEXT_DIST_DIR=.next-b npx next start -p 4001).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // The company list for /crm/find and the daily emails is read from disk, so it has to be sent along with them.
  outputFileTracingIncludes: { "/crm/find": ["./data/hvac/**/*"], "/crm/today/emails": ["./data/hvac/**/*"], "/crm/today/emails/next": ["./data/hvac/**/*"], "/crm/find/lists": ["./data/hvac/index.json.gz"] },
  async headers() {
    return [
      {
        source: "/((?!f/).*)",
        headers: [...common, { key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: csp("'none'") }],
      },
      { source: "/f/:path*", headers: [...common, { key: "Content-Security-Policy", value: csp("*", true) }] },
    ];
  },
};

export default nextConfig;
