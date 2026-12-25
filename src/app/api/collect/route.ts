import { UserError } from "@/lib/errors";
import { log } from "@/lib/log";
import { collect } from "@/services/collect";

const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" };
export const OPTIONS = () => new Response(null, { status: 204, headers: cors });
export async function POST(req: Request) {
  const body = await req.text();
  if (body.length > 6000) return new Response(null, { status: 413, headers: cors });
  try {
    const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
    await collect(JSON.parse(body), req.headers.get("origin"), ip);
    return new Response(null, { status: 204, headers: cors });
  } catch (e) {
    if (e instanceof UserError || e instanceof SyntaxError) return new Response(null, { status: e instanceof UserError ? e.status : 400, headers: cors });
    log("error", "collect.failed", { reason: String(e) });
    return new Response(null, { status: 500, headers: cors });
  }
}
