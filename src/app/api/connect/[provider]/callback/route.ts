import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { open } from "@/lib/crypto";
import { messageOf, UserError } from "@/lib/errors";
import { log } from "@/lib/log";
import { requireProject, requireUser } from "@/services/auth";
import { finishOAuth, type Pending } from "@/services/integrations";

/** The cookie proves the same browser, and the same person, started this. */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const query = Object.fromEntries(new URL(req.url).searchParams);
  const user = await requireUser("/start");
  const jar = await cookies();
  const name = `connect_${(query.state ?? "").replace(/[^\w-]/g, "")}`;
  const sealed = jar.get(name)?.value;
  let pending: Pending | null = null;
  try {
    pending = sealed ? (JSON.parse(open(sealed)) as Pending) : null;
  } catch {}
  if (!pending || pending.provider !== provider || pending.userId !== user.id) redirect("/start");
  jar.delete({ name, path: "/api/connect" });
  const { ctx } = await requireProject(pending.projectId);
  const base = `/p/${ctx.projectId}/settings/integrations`;
  let to: string;
  try {
    if (query.error) throw new UserError("You said no, or the sign-in was cancelled. Nothing was connected.");
    const { pick } = await finishOAuth(ctx, pending, query);
    to = `${base}?connected=${provider}${pick ? "&pick=1" : ""}`;
  } catch (e) {
    if (!(e instanceof UserError)) log("error", "connect.failed", { provider, reason: String(e) });
    to = `${base}?problem=${encodeURIComponent(messageOf(e))}`;
  }
  redirect(to);
}
