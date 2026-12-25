import { publicSnapshot } from "@/services/snapshots";
/** The headline only. The token is a secret, and the full result needs an account. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const s = await publicSnapshot((await params).token);
  return s ? Response.json(s, { headers: { "cache-control": "no-store" } }) : Response.json({ error: { code: "not_found", message: "That snapshot was not found." } }, { status: 404 });
}
