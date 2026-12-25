import type { Metadata } from "next";
import { decideCompetitor, saveBrandForm } from "@/app/actions/project";
import { ActionForm, Submit } from "@/components/form";
import { Badge, Card, Field, Grid, Input, More, Notice, PageHeader, Select, Stack, Textarea } from "@/components/ui";
import type { Row } from "@/lib/db";
import { isAmbiguous } from "@/lib/extract";
import { requireProject } from "@/services/auth";
import { allBrands, BRAND_KINDS } from "@/services/brands";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "Brands and competitors" };
function Fields({ b, kind }: { b?: Row; kind?: boolean }) {
  const id = b?.id ?? "new";
  return (
    <>
      <Grid>
        <Field label="Name" name={`name-${id}`}>
          <Input id={`name-${id}`} name="name" required defaultValue={b?.name} />
        </Field>
        {kind && (
          <Field label="Type" name={`kind-${id}`}>
            <Select
              id={`kind-${id}`}
              name="kind"
              options={Object.entries(BRAND_KINDS)
                .filter(([k]) => k !== "own")
                .reverse()
                .map(([value, label]) => ({ value, label }))}
            />
          </Field>
        )}
        <Field label="Websites" name={`domains-${id}`} hint="One per line. Links to any of these count.">
          <Textarea id={`domains-${id}`} name="domains" rows={2} defaultValue={b?.domains.join("\n")} />
        </Field>
        <Field label="Other names people use" name={`aliases-${id}`} hint="One per line.">
          <Textarea id={`aliases-${id}`} name="aliases" rows={2} defaultValue={b?.aliases.join("\n")} />
        </Field>
      </Grid>
      <More summary="The name is also an ordinary word">
        <Grid>
          <Field label="Only count it near these words" name={`context-${id}`} hint="For a brand called Kettle: crisps, snack, salted.">
            <Textarea id={`context-${id}`} name="context" rows={2} defaultValue={b?.context_words.join("\n")} />
          </Field>
          <Field label="Never count these phrases" name={`exclude-${id}`} hint="For example: kettle bell.">
            <Textarea id={`exclude-${id}`} name="exclude" rows={2} defaultValue={b?.exclude_phrases.join("\n")} />
          </Field>
        </Grid>
      </More>
    </>
  );
}
export default async function Brands({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const rows = await allBrands(ctx);
  const active = rows.filter((b) => b.status === "active"),
    waiting = rows.filter((b) => b.status === "suggested");
  return (
    <>
      <PageHeader title="Brands and competitors" intro="Add as many as you like, at no extra cost. We read your stored answers again whenever this changes, so history fills in." />
      <SettingsTabs projectId={projectId} current="brands" />
      <Stack className="space-y-6">
        {waiting.length > 0 && (
          <Card title="Suggested competitors" note="These were named often in your answers.">
            {waiting.map((b) => (
              <ActionForm key={b.id} action={decideCompetitor.bind(null, projectId, b.id)} className="flex flex-wrap items-center gap-3 border-b border-line py-2 last:border-0">
                <span className="flex-1 font-medium">
                  {b.name} <span className="font-normal text-muted">{b.domains.join(", ")}</span>
                </span>
                <Submit small name="do" value="accept">
                  Track
                </Submit>
                <Submit small variant="secondary" name="do" value="reject">
                  Not a competitor
                </Submit>
              </ActionForm>
            ))}
          </Card>
        )}
        <Card title="Add one">
          <ActionForm action={saveBrandForm.bind(null, projectId, null)} resetOnOk className="space-y-4">
            <Fields kind />
            <Submit>Add</Submit>
          </ActionForm>
        </Card>
        <Card title="Tracked now">
          <div className="divide-y divide-line">
            {active.map((b) => (
              <details key={b.id} className="py-3">
                <summary className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{b.name}</span>
                  <Badge tone={b.kind === "competitor" ? "neutral" : "beam"}>{BRAND_KINDS[b.kind as keyof typeof BRAND_KINDS]}</Badge>
                  <span className="text-sm text-muted">{b.domains.join(", ")}</span>
                </summary>
                <ActionForm action={saveBrandForm.bind(null, projectId, b.id)} className="mt-4 space-y-4">
                  {isAmbiguous(b.name) && !b.context_words.length && (
                    <Notice tone="warn" title="This name is an ordinary word">
                      Add a few words that show when an answer means the brand, or we may miss mentions.
                    </Notice>
                  )}
                  <Fields b={b} />
                  <div className="flex gap-2">
                    <Submit>Save</Submit>
                    {b.kind !== "own" && (
                      <Submit variant="danger" name="do" value="remove" confirm={`Remove ${b.name}? Its history goes too.`}>
                        Remove
                      </Submit>
                    )}
                  </div>
                </ActionForm>
              </details>
            ))}
          </div>
        </Card>
      </Stack>
    </>
  );
}
