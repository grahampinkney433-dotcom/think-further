import type { Metadata } from "next";
import { createPersona, deletePersona, deleteQuestions, deleteSegment, questionsToPrompts, saveSegment, uploadQuestions } from "@/app/actions/money";
import { ActionForm, Submit } from "@/components/form";
import { Badge, Card, EmptyState, Field, Grid, Input, PageHeader, Select, Stack, Table, Td, Textarea, TextLink } from "@/components/ui";
import { integrations } from "@/lib/config";
import { money, number, percent } from "@/lib/format";
import { requireProject } from "@/services/auth";
import { lastDays } from "@/services/measure";
import { settings } from "@/services/revenue";
import { FIELDS, findSegments, listPersonas, listSegments, QUESTION_SOURCES, type QuestionSource, questionCounts, segmentVisibility, topQuestions } from "@/services/segments";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "Customers" };
export default async function Customers({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const [ideas, saved, personas, counts, questions, seen, { currency }] = await Promise.all([
    findSegments(ctx),
    listSegments(ctx),
    listPersonas(ctx),
    questionCounts(ctx),
    topQuestions(ctx),
    segmentVisibility(ctx, lastDays(28)),
    settings(ctx),
  ]);
  const have = new Set(saved.map((s) => `${s.definition?.field}|${s.definition?.value}`));
  const min = integrations.minSegmentPeople;
  return (
    <>
      <PageHeader title="Settings" intro="Groups of your real customers, and the questions they ask." />
      <SettingsTabs projectId={projectId} current="customers" />
      <Stack className="space-y-6">
        <Card title="Your segments" note={`A segment is a group of at least ${min} customers. We never show or use anyone on their own.`}>
          {saved.length ? (
            <Table caption="Saved segments" head={["Segment", "Customers", "Revenue", "Average order", "Named in answers", "Elsewhere", ""]}>
              {saved.map((s) => {
                const v = seen.rows.find((r) => r.id === s.id);
                return (
                  <tr key={s.id}>
                    <Td className="font-medium">
                      {s.name}
                      <span className="block text-sm font-normal text-muted">{s.prompts} prompts</span>
                    </Td>
                    <Td>{number(s.people)}</Td>
                    <Td>{s.revenue === null ? "Not known" : money(Number(s.revenue), currency)}</Td>
                    <Td>{s.average_order_value === null ? "Not known" : money(Number(s.average_order_value), currency)}</Td>
                    <Td>{v ? percent(v.inside) : "Add prompts"}</Td>
                    <Td>{v ? percent(v.outside) : ""}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-2">
                        <ActionForm action={createPersona.bind(null, projectId, s.id)}>
                          <Submit small variant="secondary">
                            Make a persona
                          </Submit>
                        </ActionForm>
                        <ActionForm action={deleteSegment.bind(null, projectId, s.id)}>
                          <Submit small variant="quiet" confirm={`Remove ${s.name}?`}>
                            Remove
                          </Submit>
                        </ActionForm>
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            <p className="text-muted">None saved yet. Pick from the groups we found below.</p>
          )}
          {seen.weighted !== null && (
            <p className="mt-4">
              Counting each segment by what it spends, AI assistants name you in <strong>{percent(seen.weighted)}</strong> of answers.
            </p>
          )}
        </Card>
        <Card title="Groups found in your orders">
          {ideas.length ? (
            <Table caption="Groups found" head={["Group", "Type", "Customers", "Revenue", "Average order", ""]}>
              {ideas.map((i) => (
                <tr key={`${i.field}|${i.value}`}>
                  <Td className="font-medium">{i.name}</Td>
                  <Td>{FIELDS[i.field]}</Td>
                  <Td>{number(i.people)}</Td>
                  <Td>{money(i.revenue, currency)}</Td>
                  <Td>{money(i.orderValue, currency)}</Td>
                  <Td>
                    {have.has(`${i.field}|${i.value}`) ? (
                      <Badge tone="good">Saved</Badge>
                    ) : (
                      <ActionForm action={saveSegment.bind(null, projectId, i.field, i.value)}>
                        <Submit small variant="secondary">
                          Save
                        </Submit>
                      </ActionForm>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyState title="No groups yet" action={<TextLink href={`/p/${projectId}/settings/integrations`}>Connect your shop or upload orders</TextLink>}>
              We need orders from at least {min} customers.
            </EmptyState>
          )}
        </Card>
        {personas.length > 0 && (
          <Card title="Personas" note="Written by AI from group totals only." action={<TextLink href={`/p/${projectId}/prompts/personas`}>Ask prompts as a persona</TextLink>}>
            <Grid>
              {personas.map((p) => (
                <div key={p.id} className="rounded-control border border-line p-4">
                  <h3 className="font-semibold">{p.name}</h3>
                  <p className="mt-1 text-muted">{p.description}</p>
                  <ActionForm action={deletePersona.bind(null, projectId, p.id)} className="mt-2">
                    <Submit small variant="quiet" confirm={`Remove ${p.name}?`}>
                      Remove
                    </Submit>
                  </ActionForm>
                </div>
              ))}
            </Grid>
          </Card>
        )}
        <Card
          id="questions"
          title="Questions your customers ask"
          note="We keep only the questions. Names, contact details, order numbers and everything else in the text are removed before anything is saved."
          action={
            counts.some((c) => c.n > c.used) && (
              <ActionForm action={questionsToPrompts.bind(null, projectId)}>
                <Submit small>Turn into prompts</Submit>
              </ActionForm>
            )
          }
        >
          <Stack className="space-y-5">
            {counts.length > 0 && (
              <ul className="flex flex-wrap gap-3">
                {counts.map((c) => (
                  <li key={c.source} className="flex items-center gap-2 rounded-control bg-sunk px-3 py-1">
                    {QUESTION_SOURCES[c.source as QuestionSource]}: {c.n}
                    <ActionForm action={deleteQuestions.bind(null, projectId, c.source as QuestionSource)}>
                      <Submit small variant="quiet" confirm="Delete these questions?">
                        Delete
                      </Submit>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
            {questions.length > 0 && (
              <Table caption="Most asked" head={["Question", "From", "Times"]}>
                {questions.map((x) => (
                  <tr key={x.id}>
                    <Td>{x.text}</Td>
                    <Td className="text-muted">{QUESTION_SOURCES[x.source as QuestionSource]}</Td>
                    <Td>{number(x.times)}</Td>
                  </tr>
                ))}
              </Table>
            )}
            <ActionForm action={uploadQuestions.bind(null, projectId)} className="space-y-4">
              <Grid>
                <Field label="Where are they from?" name="source">
                  <Select
                    name="source"
                    options={Object.entries(QUESTION_SOURCES)
                      .filter(([k]) => k !== "search_console" && k !== "ad_terms")
                      .map(([value, label]) => ({ value, label }))}
                  />
                </Field>
                <Field label="File" name="file" hint="CSV or plain text">
                  <Input name="file" type="file" accept=".csv,.txt,.tsv,.vtt,text/*" />
                </Field>
              </Grid>
              <Field label="Or paste text" name="text">
                <Textarea name="text" rows={4} />
              </Field>
              <Submit variant="secondary">Find the questions</Submit>
            </ActionForm>
          </Stack>
        </Card>
      </Stack>
    </>
  );
}
