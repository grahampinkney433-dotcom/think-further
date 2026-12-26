import { publicSnapshot } from "@/services/snapshots";
/** The short result. The token is a secret, given only to whoever asked for the check. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const s = await publicSnapshot((await params).token);
  return s ? Response.json(s, { headers: { "cache-control": "no-store" } }) : Response.json({ error: { code: "not_found", message: "That snapshot was not found." } }, { status: 404 });
}
