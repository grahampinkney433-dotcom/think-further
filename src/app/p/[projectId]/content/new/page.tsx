import type { Metadata } from "next";
import { write } from "@/app/actions/act";
import { ActionForm, Submit } from "@/components/form";
import { PromptPicker } from "@/components/prompt-picker";
import { Card, Check, Field, Input, Notice, PageHeader, Stack, Textarea, TextLink } from "@/components/ui";
import { creditCost } from "@/lib/config";
import { requireProject } from "@/services/auth";
import { facts } from "@/services/brandkit";
import { COST, KINDS, type Kind, promptsToWriteFor } from "@/services/content";
import { read } from "@/services/context";
import { usage } from "@/services/quota";

export const metadata: Metadata = { title: "Write something" };
export const maxDuration = 300;
const ABOUT: Record<Kind, string> = {
  brief: "A plan for one page: who it is for, the short answer, each section and the facts you need.",
  article: "A full first draft from your prompts and facts.",
  optimisation: "Reads a page you have and returns a clearer version, with a list of changes.",
  faq: "5 to 8 real questions with short answers.",
  summary: "A few lines to go at the top of a page you have.",
  comparison: "A fair table of you and your competitors, using only what their own websites say.",
};
export default async function New({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string | string[]>> }) {
  const { projectId } = await params;
  const [{ ctx }, q] = await Promise.all([requireProject(projectId), searchParams]);
  const [prompts, u, known, rivals] = await Promise.all([
    promptsToWriteFor(ctx),
    usage(ctx),
    facts(ctx),
    read(ctx, (tx) => tx`select id, name from brands where project_id = ${projectId} and kind = 'competitor' and status = 'active' order by name limit 20`),
  ]);
  const kind = typeof q.kind === "string" && q.kind in KINDS ? q.kind : "brief";
  return (
    <>
      <PageHeader title="Write something" intro={`You have ${Math.max(0, u.creditsLimit - u.creditsUsed)} action credits left this month.`} />
      {!known.length && (
        <div className="mb-5">
          <Notice tone="warn" title="Add your facts first">
            We only state facts you have given us. Without them, drafts will be full of gaps for you to fill. <TextLink href={`/p/${projectId}/settings/facts`}>Add your facts</TextLink>
          </Notice>
        </div>
      )}
      <Card>
        <ActionForm action={write.bind(null, projectId)} className="space-y-6">
          <fieldset>
            <legend className="mb-2 font-medium">What do you need?</legend>
            <div className="grid gap-2 md:grid-cols-2">
              {(Object.keys(KINDS) as Kind[]).map((k) => (
                <label key={k} className="flex items-start gap-3 rounded-control border border-line p-3 has-[:checked]:border-link has-[:checked]:bg-beam-soft">
                  <input type="radio" name="kind" value={k} defaultChecked={k === kind} className="mt-1 size-4 accent-action" />
                  <span>
                    <span className="font-medium">{KINDS[k]}</span> <span className="text-sm text-muted">{creditCost(COST[k])} credits</span>
                    <span className="block text-sm text-muted">{ABOUT[k]}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <PromptPicker prompts={prompts as never} chosen={([] as string[]).concat(q.prompt ?? [])} legend="Which prompts should it answer?" max={12} />
          <Field label="Page on your site" name="url" hint="Needed to improve or summarise a page. Leave empty for new pages.">
            <Input name="url" type="url" placeholder="https://" defaultValue={typeof q.url === "string" ? q.url : ""} />
          </Field>
          {rivals.length > 0 && (
            <fieldset>
              <legend className="mb-1 font-medium">Competitors, for a comparison</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {rivals.map((r) => (
                  <Check key={r.id} name="rival" value={r.id} label={r.name} />
                ))}
              </div>
            </fieldset>
          )}
          <Field label="Notes for the writer" name="instructions" hint="Who it is for, what to include, what to avoid. Do not add personal details.">
            <Textarea name="instructions" rows={4} maxLength={2000} defaultValue={typeof q.about === "string" ? `Answer this search: ${q.about.slice(0, 300)}` : ""} />
          </Field>
          <Submit pending="Writing. This can take a minute or two…">Write it</Submit>
        </ActionForm>
      </Card>
      <Stack className="mt-4">
        <p className="text-sm text-muted">AI writes the first draft from your facts and your own answers data. Always check it before you publish.</p>
      </Stack>
    </>
  );
}
