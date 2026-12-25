import { headers } from "next/headers";
import type { ReactNode } from "react";
import { Locked, Shell } from "@/components/shell";
import { canRead } from "@/lib/access";
import { requireProject, workspacesOf } from "@/services/auth";

export default async function ProjectLayout({ children, params }: { children: ReactNode; params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { user, ctx } = await requireProject(projectId);
  // Services refuse too. This only decides what the person sees.
  const settings = ((await headers()).get("x-path") ?? "").startsWith(`/p/${projectId}/settings`);
  return (
    <Shell user={user} ctx={ctx} workspaces={await workspacesOf(user.id)} projectId={projectId}>
      {canRead(ctx.access) || settings ? children : <Locked ctx={ctx} />}
    </Shell>
  );
}
