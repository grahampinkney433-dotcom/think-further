import type { ReactNode } from "react";
import { Shell } from "@/components/shell";
import { requireOrg, workspacesOf } from "@/services/auth";

export default async function OrgLayout({ children, params }: { children: ReactNode; params: Promise<{ orgId: string }> }) {
  const { user, ctx } = await requireOrg((await params).orgId);
  return (
    <Shell user={user} ctx={ctx} workspaces={await workspacesOf(user.id)}>
      {children}
    </Shell>
  );
}
