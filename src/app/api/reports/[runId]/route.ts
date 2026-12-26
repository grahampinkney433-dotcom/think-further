import { isUuid, requireProject } from "@/services/auth";
import { fileName, pdfOf, runById } from "@/services/reports";

/** The PDF of one finished report, drawn from the numbers kept when it was made. */
export async function GET(req: Request, { params }: { params: Promise<{ runId: string }> }): Promise<Response> {
  const { runId } = await params;
  const project = new URL(req.url).searchParams.get("project") ?? "";
  if (!isUuid(runId) || !isUuid(project)) return new Response("Not found", { status: 404 });
  const { ctx } = await requireProject(project);
  const run = await runById(ctx, runId).catch(() => null);
  if (!run) return new Response("Not found", { status: 404 });
  const pdf = await pdfOf(ctx, run, run as never);
  return new Response(new Uint8Array(pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${fileName(ctx.project.name, run.name, run.to)}"`, "cache-control": "private, no-store" },
  });
}
