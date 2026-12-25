import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireProject } from "@/services/auth";
import { hasPrompts } from "@/services/discovery";
import { SetupForm } from "./form";

export const metadata: Metadata = { title: "Set up" };
export const maxDuration = 60;
export default async function Setup({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  if (await hasPrompts(projectId)) redirect(`/p/${projectId}`);
  return <SetupForm projectId={projectId} domain={ctx.project.domain} limit={ctx.access.plan.prompts} />;
}
