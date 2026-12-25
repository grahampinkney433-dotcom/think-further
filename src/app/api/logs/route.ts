import { gunzipSync } from "node:zlib";
import { UserError } from "@/lib/errors";
import { log } from "@/lib/log";
import { receiveLogs } from "@/services/bots";
import { rateLimit } from "@/services/ratelimit";

const MAX = 25_000_000;
/** Server logs from a CDN, host or plugin. The key can come in a header, or in the address for services that cannot set one. */
export async function POST(req: Request): Promise<Response> {
  const amazon = req.headers.get("x-amz-firehose-access-key");
  const requestId = req.headers.get("x-amz-firehose-request-id");
  // Firehose only accepts its own reply shape.
  const reply = (status: number, body: Record<string, unknown>) =>
    Response.json(requestId ? { requestId, timestamp: Date.now(), ...(status >= 400 ? { errorMessage: body.error } : {}) } : body, { status, headers: { "cache-control": "no-store" } });
  try {
    const secret = amazon ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? req.headers.get("x-alugence-key") ?? new URL(req.url).searchParams.get("key") ?? "";
    if (!secret.startsWith("log_")) return reply(401, { error: "Add your log key." });
    if (Number(req.headers.get("content-length") ?? 0) > MAX) return reply(413, { error: "Send smaller batches." });
    await rateLimit("logs", secret, 600, 60);
    const raw = Buffer.from(await req.arrayBuffer());
    let body = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw, { maxOutputLength: MAX * 2 }).toString("utf8") : raw.toString("utf8");
    if (body.length > MAX * 2) return reply(413, { error: "Send smaller batches." });
    if (amazon) body = (JSON.parse(body).records as { data: string }[]).map((r) => Buffer.from(r.data, "base64").toString("utf8")).join("\n");
    else if (/^\s*\{\s*"(message|subscription|deliveryAttempt)"/.test(body)) {
      // Google Cloud Pub/Sub wraps each entry.
      const data = JSON.parse(body).message?.data;
      if (data) body = Buffer.from(data, "base64").toString("utf8");
    }
    const n = await receiveLogs(secret, body);
    return reply(200, { ok: true, ...n });
  } catch (e) {
    if (e instanceof UserError) return reply(e.status, { error: e.message });
    log("warn", "logs.failed", { reason: (e as Error).message });
    return reply(400, { error: "We could not read that batch." });
  }
}
