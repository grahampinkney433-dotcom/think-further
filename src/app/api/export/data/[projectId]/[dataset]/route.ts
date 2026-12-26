import { toCsv } from "@/lib/csv";
import { UserError } from "@/lib/errors";
import { requireProject } from "@/services/auth";
import { audit } from "@/services/context";
import { dataset } from "@/services/exports";
import { filterFrom } from "@/services/measure";

export async function GET(req: Request, { params }: { params: Promise<{ projectId: string; dataset: string }> }): Promise<Response> {
  const { projectId, dataset: key } = await params;
  const { ctx } = await requireProject(projectId);
  const q = Object.fromEntries(new URL(req.url).searchParams);
  try {
    const t = await dataset(ctx, key, filterFrom(q));
    await audit(ctx, "export.data", key, { rows: t.rows.length });
    const json = q.format === "json";
    const name = `${ctx.project.domain}-${key}`.replace(/[^a-z0-9_-]+/gi, "-");
    return new Response(json ? JSON.stringify(t.rows) : toCsv(t.rows, Object.keys(t.columns)), {
      headers: {
        "content-type": json ? "application/json" : "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${name}.${json ? "json" : "csv"}"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof UserError) return new Response(e.message, { status: e.status });
    throw e;
  }
}
