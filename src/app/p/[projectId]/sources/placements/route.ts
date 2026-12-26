import { toCsv } from "@/lib/csv";
import { messageOf, UserError } from "@/lib/errors";
import { requireProject } from "@/services/auth";
import { filterFrom } from "@/services/measure";
import { placements } from "@/services/products";

/** Website placements in the shape Google Ads takes when you paste or upload a list. */
export async function GET(req: Request, { params }: { params: Promise<{ projectId: string }> }): Promise<Response> {
  const { ctx } = await requireProject((await params).projectId);
  try {
    const f = filterFrom(Object.fromEntries(new URL(req.url).searchParams));
    const rows = (await placements(ctx, f, 200)).filter((r) => r.google);
    return new Response(
      toCsv(
        rows.map((r) => ({ Placement: r.domain, "Links in AI answers": r.links, Prompts: r.prompts })),
        ["Placement", "Links in AI answers", "Prompts"],
      ),
      {
        headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="ai-placements.csv"', "cache-control": "no-store" },
      },
    );
  } catch (e) {
    return new Response(messageOf(e), { status: e instanceof UserError ? e.status : 500 });
  }
}
