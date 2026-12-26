import type { Metadata } from "next";
import { deletePersona } from "@/app/actions/money";
import { askAsPersona, keepPersona } from "@/app/actions/research";
import { link, RateCell } from "@/components/data";
import { ActionForm, Submit } from "@/components/form";
import { PromptPicker } from "@/components/prompt-picker";
import { Card, EmptyState, EvidenceTag, Field, Grid, Input, More, PageHeader, Stack, Table, Td, Textarea, TextLink } from "@/components/ui";
import { percent } from "@/lib/format";
import { requireProject } from "@/services/auth";
import { promptsToWriteFor } from "@/services/content";
import { lastDays } from "@/services/measure";
import { listPersonas, personaResults } from "@/services/segments";

export const metadata: Metadata = { title: "Personas" };
const Fields = ({ p }: { p?: Record<string, string> }) => (
  <>
    <Grid>
      <Field label="Name" name={`name-${p?.id ?? "new"}`}>
        <Input id={`name-${p?.id ?? "new"}`} name="name" required maxLength={80} defaultValue={p?.name} placeholder="Office manager" />
      </Field>
      <Field label="Who they are" name={`description-${p?.id ?? "new"}`} hint="For your team. Optional.">
        <Input id={`description-${p?.id ?? "new"}`} name="description" maxLength={600} defaultValue={p?.description} />
      </Field>
    </Grid>
    <Field
      label="What they say before the question"
      name={`voice-${p?.id ?? "new"}`}
      hint="In their own words. We put this in front of each question they ask. Leave out names and other personal details."
    >
      <Textarea
        id={`voice-${p?.id ?? "new"}`}
        name="voice"
        rows={2}
        required
        maxLength={300}
        defaultValue={p?.voice || p?.description}
        placeholder="I buy coffee for an office of 12 people and have to stay under £60 a month."
      />
    </Field>
  </>
);
export default async function Personas({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const [list, results, prompts] = await Promise.all([listPersonas(ctx), personaResults(ctx, lastDays(28)), promptsToWriteFor(ctx)]);
  const can = ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only";
  const base = `/p/${projectId}`;
  return (
    <>
      <PageHeader title="Personas" intro="AI gives different answers to different people. Ask your prompts as a type of customer, and see whether you still come up." />
      <Stack className="space-y-6">
        {results.some((r) => r.prompts) && (
          <Card title="Results by persona, last 28 days" note="“Asked by anyone” is the same questions with nothing said about the person." action={<EvidenceTag kind="Observed" />}>
            <Table caption="Results by persona" head={["Persona", "Prompts", "Names you", "Asked by anyone", "Strongest competitor", ""]}>
              {results
                .filter((r) => r.prompts)
                .map((r) => (
                  <tr key={r.id}>
                    <Td className="font-medium">{r.name}</Td>
                    <Td>{r.prompts}</Td>
                    <Td>
                      <RateCell r={r.own.mentionRate} bold />
                    </Td>
                    <Td>{r.plain ? <RateCell r={r.plain} /> : <span className="text-muted">Nothing to compare</span>}</Td>
                    <Td>{r.leader && `${r.leader.name} ${percent(r.leader.rate)}`}</Td>
                    <Td>
                      <TextLink href={link(`${base}/visibility`, { persona: r.id })}>Details</TextLink>
                    </Td>
                  </tr>
                ))}
            </Table>
          </Card>
        )}
        {list.length ? (
          list.map((p) => (
            <Card key={p.id} title={p.name} note={p.description}>
              <p>
                They start with: <q>{p.voice || p.description}</q>
              </p>
              {can && (
                <>
                  <More summary="Ask your prompts as this persona">
                    <ActionForm action={askAsPersona.bind(null, projectId, p.id)} className="space-y-3">
                      <PromptPicker prompts={prompts.map((x) => ({ ...x })) as never} chosen={[]} legend="Which prompts?" max={50} name="ids" />
                      <p className="text-sm text-muted">Each one is added as another prompt and counts towards your plan. The plain prompt stays, so you can compare them.</p>
                      <Submit small>Add them</Submit>
                    </ActionForm>
                  </More>
                  <More summary="Change or remove">
                    <ActionForm action={keepPersona.bind(null, projectId, p.id)} className="space-y-3">
                      <Fields p={p as never} />
                      <Submit small>Save</Submit>
                    </ActionForm>
                    <ActionForm action={deletePersona.bind(null, projectId, p.id)} className="mt-2">
                      <Submit small variant="quiet" confirm={`Remove ${p.name}?`}>
                        Remove
                      </Submit>
                    </ActionForm>
                  </More>
                </>
              )}
            </Card>
          ))
        ) : (
          <EmptyState title="No personas yet">
            Write one below, or <TextLink href={`${base}/settings/customers`}>make one from a group of your real customers</TextLink>.
          </EmptyState>
        )}
        {can && (
          <Card title="New persona">
            <ActionForm action={keepPersona.bind(null, projectId, null)} resetOnOk className="space-y-4">
              <Fields />
              <Submit>Save persona</Submit>
            </ActionForm>
          </Card>
        )}
      </Stack>
    </>
  );
}
