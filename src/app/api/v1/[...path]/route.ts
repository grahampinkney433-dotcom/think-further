import { toCsv } from "@/lib/csv";
import { UserError } from "@/lib/errors";
import { apiContext, jsonError, keyFrom, keyProjects, noStore } from "@/services/api";
import { OPERATIONS, runOperation } from "@/services/operations";

type Args = { params: Promise<{ path: string[] }> };
const missing = () => new UserError("There is nothing at that address. The list of addresses is at /api/v1/openapi.json.", 404, "not_found");

async function handle(req: Request, { params }: Args): Promise<Response> {
  try {
    const { path } = await params;
    const key = await keyFrom(req);
    if (path[0] !== "projects") throw missing();
    if (path.length === 1 && req.method === "GET") return Response.json({ items: await keyProjects(key) }, { headers: noStore });
    const op = path.length === 3 && OPERATIONS.find((o) => o.path === path[2] && (o.write ? "POST" : "GET") === req.method);
    if (!op) throw missing();
    let input: unknown = Object.fromEntries(new URL(req.url).searchParams);
    if (op.write) {
      if (Number(req.headers.get("content-length") ?? 0) > 1_000_000) throw new UserError("That is too much in one request.", 413, "too_large");
      input = await req.json().catch(() => {
        throw new UserError("Send the details as JSON.", 400, "invalid_input");
      });
    }
    const out = await runOperation(await apiContext(key, path[1]), op, input);
    if (op.name === "export_data" && new URL(req.url).searchParams.get("format") === "csv") {
      const t = out as { rows: Record<string, unknown>[]; columns: Record<string, string>; more: boolean };
      return new Response(toCsv(t.rows, Object.keys(t.columns)), { headers: { ...noStore, "content-type": "text/csv; charset=utf-8", "x-more": String(t.more) } });
    }
    return Response.json(out, { headers: noStore });
  } catch (e) {
    return jsonError(e);
  }
}

export { handle as GET, handle as POST };
