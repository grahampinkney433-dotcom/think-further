import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

/** Adds a content security policy with a fresh nonce to every page, and keeps the sign-in session alive. */
export async function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws:" : ""} https://challenges.cloudflare.com https://*.ingest.sentry.io https://*.ingest.de.sentry.io`,
    "frame-src https://challenges.cloudflare.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
    "frame-ancestors 'none'",
    ...(process.env.APP_URL?.startsWith("https://") ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  headers.set("x-path", request.nextUrl.pathname);
  const build = () => {
    const r = NextResponse.next({ request: { headers } });
    r.headers.set("content-security-policy", csp);
    return r;
  };

  // A customer's own report domain serves shared reports and nothing else.
  const host = request.headers.get("host")?.split(":")[0].toLowerCase();
  const own = process.env.APP_URL ? new URL(process.env.APP_URL).hostname : "localhost";
  const internal = !host || host === own || host === "localhost" || host === "127.0.0.1" || host.endsWith(".vercel.app");
  if (!internal && !/^\/(s|_next|brand)\//.test(request.nextUrl.pathname)) return new NextResponse("Not found", { status: 404 });

  let response = build();
  if (request.cookies.getAll().some((c) => c.name.startsWith("sb-")) && process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY) {
    const supabase = createServerClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value } of list) request.cookies.set(name, value);
          headers.set("cookie", request.cookies.toString());
          response = build();
          for (const { name, value, options } of list) response.cookies.set(name, value, options);
          response.headers.set("cache-control", "private, no-store");
        },
      },
    });
    await supabase.auth.getClaims();
  }
  return response;
}
export const config = { matcher: ["/((?!api/|_next/static|_next/image|brand/|favicon.ico|icon.svg|robots.txt|t.js|embed.js).*)"] };
