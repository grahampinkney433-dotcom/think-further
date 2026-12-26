import { redirect } from "next/navigation";
import { appUrl } from "@/lib/env";
import { messageOf, UserError } from "@/lib/errors";
import { comingSoon } from "@/lib/features";
import { requireProject } from "@/services/auth";
import { startOAuth } from "@/services/integrations";

export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const q = new URL(req.url).searchParams;
  const { ctx } = await requireProject(q.get("project") ?? "");
  let to: string;
  try {
    if (comingSoon(provider)) throw new UserError("That connection is coming soon.");
    const { url, nonce, sealed } = startOAuth(ctx, provider, { shop: q.get("shop") ?? "" });
    const { cookies } = await import("next/headers");
    (await cookies()).set(`connect_${nonce}`, sealed, { httpOnly: true, secure: appUrl().startsWith("https"), sameSite: "lax", maxAge: 900, path: "/api/connect" });
    to = url;
  } catch (e) {
    to = `/p/${ctx.projectId}/settings/integrations?problem=${encodeURIComponent(messageOf(e))}`;
  }
  redirect(to);
}
