import { isUuid } from "@/services/auth";
import { logoBytes } from "@/services/branding";

export async function GET(req: Request, { params }: { params: Promise<{ projectId: string }> }): Promise<Response> {
  const { projectId } = await params;
  const found = isUuid(projectId) ? await logoBytes(projectId, new URL(req.url).searchParams.get("k") ?? "") : null;
  if (!found) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(found.bytes), { headers: { "content-type": found.type, "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" } });
}
