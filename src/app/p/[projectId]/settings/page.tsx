import type { Metadata } from "next";
import { saveProject, saveWeights } from "@/app/actions/project";
import { ActionForm, Submit } from "@/components/form";
import { Card, Check, Field, Grid, Input, PageHeader, Stack } from "@/components/ui";
import { ENGINES, location } from "@/lib/config";
import { DEFAULT_WEIGHTS } from "@/lib/metrics";
import { requireProject } from "@/services/auth";
import { weightsOf } from "@/services/measure";
import { SettingsTabs } from "./tabs";

export const metadata: Metadata = { title: "Settings" };
const LABELS = {
  mention: "Named in the answer",
  citation: "Linked to as a source",
  position: "How early you are named",
  sentiment: "How you are described",
  recommendation: "Actively recommended",
} as const;
export default async function Settings({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const w = weightsOf(ctx),
    p = ctx.project;
  return (
    <>
      <PageHeader title="Settings" intro={`${p.domain}, ${location(p.country).name}`} />
      <SettingsTabs projectId={projectId} current="general" />
      <Stack className="space-y-6">
        <Card title="Project">
          <ActionForm action={saveProject.bind(null, projectId)} className="space-y-5">
            <Grid cols={3}>
              <Field label="Project name" name="name">
                <Input name="name" required maxLength={120} defaultValue={p.name} />
              </Field>
              <Field label="Industry" name="industry">
                <Input name="industry" defaultValue={p.industry ?? ""} />
              </Field>
              <Field label="Time zone" name="timezone">
                <Input name="timezone" defaultValue={p.timezone} />
              </Field>
            </Grid>
            <fieldset>
              <legend className="mb-1 font-medium">AI assistants to track</legend>
              {ENGINES.filter((e) => e.core || e.id === "perplexity").map((e) => (
                <Check
                  key={e.id}
                  name="engines"
                  value={e.id}
                  defaultChecked={p.engines.includes(e.id)}
                  label={
                    <>
                      {e.name} <span className="text-muted">{e.core ? "daily" : "weekly"}</span>
                    </>
                  }
                />
              ))}
              <p className="mt-1 text-sm text-muted">
                Claude and Grok are set on each prompt, because they use action credits. We do not track{" "}
                {ENGINES.filter((e) => e.status !== "live")
                  .map((e) => e.name)
                  .join(", ")}{" "}
                because there is no permitted way to collect their answers yet.
              </p>
            </fieldset>
            <Check
              name="benchmark"
              defaultChecked={p.benchmark_opt_in}
              label="Include this project in anonymous industry averages. Your name and prompts are never shown, and a group needs at least five companies."
            />
            <Submit>Save</Submit>
          </ActionForm>
        </Card>
        <Card id="weights" title="Alugence Score weights" note="Change what matters most to you. We rescale the weights so they always add up to 100%.">
          <ActionForm action={saveWeights.bind(null, projectId)} className="space-y-4">
            <Grid cols={3}>
              {(Object.keys(DEFAULT_WEIGHTS) as (keyof typeof LABELS)[]).map((k) => (
                <Field key={k} label={LABELS[k]} name={k} hint={`Standard: ${DEFAULT_WEIGHTS[k]}`}>
                  <Input name={k} type="number" min={0} max={100} defaultValue={w[k]} />
                </Field>
              ))}
            </Grid>
            <div className="flex gap-2">
              <Submit>Save weights</Submit>
              <Submit variant="secondary" name="do" value="reset">
                Use the standard weights
              </Submit>
            </div>
          </ActionForm>
        </Card>
      </Stack>
    </>
  );
}
