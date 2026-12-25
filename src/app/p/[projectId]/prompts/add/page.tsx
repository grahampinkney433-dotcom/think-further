import type { Metadata } from "next";
import { addPrompt } from "@/app/actions/project";
import { ActionForm, Submit } from "@/components/form";
import { Card, Check, Field, Grid, Input, More, PageHeader, Select, Stack, Textarea, TextLink } from "@/components/ui";
import { creditCost, LANGUAGE_NAMES, LIVE_ENGINES, locations } from "@/lib/config";
import { requireProject } from "@/services/auth";
import { read } from "@/services/context";

export const metadata: Metadata = { title: "Add prompts" };
export default async function Add({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const personas = await read(ctx, (tx) => tx`select id, name from personas where project_id = ${projectId} order by name`);
  return (
    <>
      <PageHeader title="Add prompts" intro="Write them the way a customer would ask. One per line, or paste from a spreadsheet." />
      <Card>
        <ActionForm action={addPrompt.bind(null, projectId)} resetOnOk className="space-y-5">
          <Field label="Prompts" name="text" hint="Leave out names, emails and other personal details. We refuse prompts that contain them.">
            <Textarea name="text" rows={7} placeholder={"best coffee subscription in the uk\nwhere can I buy fresh coffee beans online"} />
          </Field>
          <Field
            label="Or choose a CSV file"
            name="file"
            hint="It needs a column called prompt. It can also have country, city, language, topic, category, tags, intent, funnel, engines and frequency."
          >
            <input id="file" name="file" type="file" accept=".csv,.tsv,.txt,text/csv" className="block" />
          </Field>
          <Grid cols={3}>
            <Field label="Country" name="country">
              <Select name="country" defaultValue={ctx.project.country} options={locations.map((l) => ({ value: l.country, label: l.name }))} />
            </Field>
            <Field label="City (optional)" name="city" hint="For local searches.">
              <Input name="city" placeholder="Leeds" />
            </Field>
            <Field label="Language" name="language">
              <Select name="language" defaultValue={ctx.project.language} options={Object.entries(LANGUAGE_NAMES).map(([value, label]) => ({ value, label }))} />
            </Field>
            <Field label="Topic (optional)" name="topic">
              <Input name="topic" />
            </Field>
            <Field label="Tags (optional)" name="tags" hint="Separate with commas.">
              <Input name="tags" />
            </Field>
            <Field label="How often" name="frequency">
              <Select
                name="frequency"
                options={[
                  { value: "daily", label: "Daily" },
                  { value: "weekly", label: "Weekly" },
                ]}
              />
            </Field>
            {personas.length > 0 && (
              <Field label="Asked by" name="persona">
                <Select name="persona" options={[{ value: "", label: "Anyone" }, ...personas.map((p) => ({ value: p.id, label: p.name }))]} />
              </Field>
            )}
          </Grid>
          <More summary="Choose engines for these prompts">
            <Stack className="space-y-1">
              <p className="text-muted">Leave all unticked to use the engines set for this project.</p>
              {LIVE_ENGINES.map((e) => (
                <Check
                  key={e.id}
                  name="engines"
                  value={e.id}
                  label={
                    <>
                      {e.name}
                      {!e.core && e.id !== "perplexity" && <span className="text-muted"> weekly, {creditCost(e.creditAction as "recheck_core")} action credits each time</span>}
                      {e.id === "perplexity" && <span className="text-muted"> weekly, included</span>}
                    </>
                  }
                />
              ))}
            </Stack>
          </More>
          <Submit>Add prompts</Submit>
        </ActionForm>
      </Card>
      <p className="mt-4">
        <TextLink href={`/p/${projectId}/prompts`}>Back to prompts</TextLink>
      </p>
    </>
  );
}
