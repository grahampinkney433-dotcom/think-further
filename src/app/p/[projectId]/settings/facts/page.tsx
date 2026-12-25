import type { Metadata } from "next";
import { fact, voice } from "@/app/actions/act";
import { ActionForm, Submit } from "@/components/form";
import { Card, Field, Grid, Input, More, PageHeader, Select, Stack, Textarea, TextLink } from "@/components/ui";
import { plural } from "@/lib/format";
import { unknownClaims } from "@/services/accuracy";
import { requireProject } from "@/services/auth";
import { brandKit, FACT_KINDS, facts } from "@/services/brandkit";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "Facts and voice" };
const kinds = Object.entries(FACT_KINDS).map(([value, label]) => ({ value, label }));
function Fields({ id, f }: { id: string; f?: { category?: string; subject?: string; value?: string; source_url?: string | null } }) {
  return (
    <Grid>
      <Field label="Kind" name={`category-${id}`}>
        <Select name="category" id={`category-${id}`} options={kinds} defaultValue={f?.category ?? "price"} />
      </Field>
      <Field label="About" name={`subject-${id}`}>
        <Input name="subject" id={`subject-${id}`} required maxLength={200} defaultValue={f?.subject} placeholder="Monthly subscription" />
      </Field>
      <Field label="The truth" name={`value-${id}`}>
        <Input name="value" id={`value-${id}`} required maxLength={500} defaultValue={f?.value} placeholder="£17 a month" />
      </Field>
      <Field label="Page that proves it (optional)" name={`source-${id}`}>
        <Input name="source" id={`source-${id}`} type="url" defaultValue={f?.source_url ?? ""} placeholder="https://" />
      </Field>
    </Grid>
  );
}
export default async function Facts({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const [{ ctx }, q] = await Promise.all([requireProject(projectId), searchParams]);
  const [list, kit, unknown] = await Promise.all([facts(ctx), brandKit(ctx), unknownClaims(ctx, 12)]);
  const can = ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only";
  return (
    <>
      <PageHeader title="Settings" intro="What is true about you, and how you like to sound. We check AI answers against your facts and use both when we write." />
      <SettingsTabs projectId={projectId} current="facts" />
      <Stack className="space-y-6">
        <Card id="facts" title="Your facts" note="One fact on each line, as exact as you can. Prices from a connected shop are checked too, so you do not need to add them.">
          {list.length ? (
            <ul className="divide-y divide-line">
              {list.map((f) => (
                <li key={f.id} className="py-3">
                  <p>
                    <strong>{f.subject}:</strong> {f.value} <span className="text-sm text-muted">{FACT_KINDS[f.category as "price"]}</span>
                  </p>
                  {can && (
                    <More
                      summary={
                        <>
                          Change<span className="sr-only"> {f.subject}</span>
                        </>
                      }
                    >
                      <ActionForm action={fact.bind(null, projectId, f.id)} className="space-y-3">
                        <Fields id={f.id} f={f} />
                        <div className="flex gap-2">
                          <Submit small>Save</Submit>
                          <Submit small variant="quiet" name="do" value="delete" confirm="Delete this fact?">
                            Delete
                          </Submit>
                        </div>
                      </ActionForm>
                    </More>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">No facts yet. Start with your prices, opening hours, delivery and what you do not sell.</p>
          )}
          {can && (
            <ActionForm key={list.length} action={fact.bind(null, projectId, null)} className="mt-5 space-y-3 border-t border-line pt-5">
              <h3 className="font-medium">Add a fact</h3>
              <Fields id="new" f={{ category: q.category, subject: q.subject, value: "" }} />
              <Submit>Add fact</Submit>
            </ActionForm>
          )}
        </Card>
        {unknown.length > 0 && (
          <Card title="Things AI says that we cannot check" note="Add a fact for any that matter, and we will watch it for you.">
            <ul className="space-y-2">
              {unknown.map((u) => (
                <li key={u.subject + u.claim} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    {u.subject}: “{u.claim}”{" "}
                    <TextLink href={`/p/${projectId}/answers/${u.answer}`} className="text-sm">
                      {plural(u.n, "answer")}
                    </TextLink>
                  </span>
                  {can && (
                    <TextLink href={`/p/${projectId}/settings/facts?${new URLSearchParams({ category: u.category, subject: u.subject })}#facts`} className="text-sm">
                      Add the truth
                    </TextLink>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card id="voice" title="Your voice" note="Used for everything we write for you.">
          <ActionForm action={voice.bind(null, projectId)} className="space-y-4">
            <fieldset disabled={!can} className="space-y-4">
              <Field label="How should you sound?" name="tone">
                <Textarea name="tone" rows={3} maxLength={2000} defaultValue={kit?.tone ?? ""} placeholder="Warm, plain and a little playful. We say “you”, never “consumers”." />
              </Field>
              <Field label="Claims you may make" name="approved" hint="One on each line. Only things you can prove.">
                <Textarea name="approved" rows={4} defaultValue={(kit?.approved_claims ?? []).join("\n")} />
              </Field>
              <Field label="Words and phrases never to use" name="banned" hint="One on each line, or separated by commas.">
                <Textarea name="banned" rows={3} defaultValue={(kit?.banned_phrases ?? []).join("\n")} />
              </Field>
              {can && <Submit>Save</Submit>}
            </fieldset>
          </ActionForm>
        </Card>
      </Stack>
    </>
  );
}
