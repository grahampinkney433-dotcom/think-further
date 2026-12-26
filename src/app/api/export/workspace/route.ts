import { log } from "@/lib/log";
import { isUuid, requireOrg } from "@/services/auth";
import { assertAdmin, audit } from "@/services/context";
import { workspaceExport } from "@/services/exports";
import { rateLimit } from "@/services/ratelimit";

export async function GET(req: Request): Promise<Response> {
  const id = new URL(req.url).searchParams.get("org") ?? "";
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const { ctx } = await requireOrg(id);
  try {
    assertAdmin(ctx);
    await rateLimit("workspace_export", id, 5, 3600);
  } catch (e) {
    return new Response((e as Error).message, { status: 403 });
  }
  await audit(ctx, "export.workspace");
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const w = writable.getWriter(),
    enc = new TextEncoder();
  workspaceExport(ctx, (t) => w.write(enc.encode(t))).then(
    () => w.close(),
    (e) => {
      log("error", "export.failed", { reason: String(e) });
      return w.abort(e).catch(() => null);
    },
  );
  return new Response(readable, { headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="alugence-export.json"', "cache-control": "private, no-store" } });
}
