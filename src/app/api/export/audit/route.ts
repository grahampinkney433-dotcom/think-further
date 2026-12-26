import { toCsv } from "@/lib/csv";
import { withSession } from "@/lib/db";
import { isUuid, requireOrg } from "@/services/auth";
import { assertAdmin, audit } from "@/services/context";

export async function GET(req: Request): Promise<Response> {
  const id = new URL(req.url).searchParams.get("org") ?? "";
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const { ctx } = await requireOrg(id);
  try {
    assertAdmin(ctx);
  } catch {
    return new Response("Only an owner or admin can download this.", { status: 403 });
  }
  const rows = await withSession(
    ctx.session,
    (tx) =>
      tx`select a.created_at as at, coalesce(p.email, a.actor) as who, a.action, a.target, a.detail from audit_log a left join profiles p on p.id = a.user_id where a.organisation_id = ${id} order by a.created_at desc limit 100000`,
  );
  await audit(ctx, "export.activity");
  return new Response(toCsv(rows, ["at", "who", "action", "target", "detail"]), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="alugence-activity.csv"', "cache-control": "private, no-store" },
  });
}
