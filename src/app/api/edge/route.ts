import { edgeFor } from "@/services/edge";

/** The Cloudflare Worker asks here for a page's version for AI crawlers. 204 means "serve the normal page". */
export async function GET(req: Request): Promise<Response> {
  const secret = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const url = new URL(req.url).searchParams.get("url") ?? "";
  const page = await edgeFor(secret, url).catch(() => null);
  if (!page) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  return new Response(page.html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, max-age=300", "x-alugence-version": String(page.version), "x-robots-tag": "noindex" },
  });
}
