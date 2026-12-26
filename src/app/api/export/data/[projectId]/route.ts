import { GET as download } from "./[dataset]/route";

/** The date form sends the table name as a field. */
export async function GET(req: Request, { params }: { params: Promise<{ projectId: string }> }): Promise<Response> {
  const { projectId } = await params;
  return download(req, { params: Promise.resolve({ projectId, dataset: new URL(req.url).searchParams.get("dataset") ?? "" }) });
}
