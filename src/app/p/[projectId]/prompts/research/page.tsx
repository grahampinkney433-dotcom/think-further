import type { Metadata } from "next";
import { PageHeader, Stack, TextLink } from "@/components/ui";
import { creditCost, locations } from "@/lib/config";
import { RESEARCH_ENGINES } from "@/providers/research";
import { requireProject } from "@/services/auth";
import { ResearchForm } from "./research-form";

export const metadata: Metadata = { title: "Research a brand or topic" };
export const maxDuration = 120;
export default async function Research({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const [{ ctx }, q] = await Promise.all([requireProject(projectId), searchParams]);
  return (
    <>
      <PageHeader title="Research a brand or topic" intro="See questions people ask AI that bring up any brand, website or topic. You do not need to track it first." />
      <Stack>
        <ResearchForm
          projectId={projectId}
          find={q.find ?? ""}
          country={ctx.project.country}
          can={["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only"}
          credits={creditCost("brand_research")}
          engines={Object.entries(RESEARCH_ENGINES).map(([value, label]) => ({ value, label }))}
          countries={locations.map((l) => ({ value: l.country, label: l.name }))}
        />
        <p>
          <TextLink href={`/p/${projectId}/prompts`}>Back to prompts</TextLink>
        </p>
      </Stack>
    </>
  );
}
