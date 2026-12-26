import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { changeWorkflow, keepWorkflow, runNow } from "@/app/actions/workflows";
import { ActionForm, Refresh, Submit } from "@/components/form";
import { Card, Field, Notice, PageHeader, Stack, Textarea, TextLink } from "@/components/ui";
import { WorkflowEditor } from "@/components/workflow-editor";
import { creditCost } from "@/lib/config";
import { memories, SKILLS } from "@/services/assistant";
import { isUuid, requireProject } from "@/services/auth";
import { COST, KINDS, promptsToWriteFor } from "@/services/content";
import { owners } from "@/services/tasks";
import { creditsFor, EVENTS, STEPS, whenText, workflow, workflowRuns } from "@/services/workflows";
import { Run, RunGrid } from "../runs";

export const metadata: Metadata = { title: "Workflow" };
export const maxDuration = 300;
export default async function Workflow({ params, searchParams }: { params: Promise<{ projectId: string; workflowId: string }>; searchParams: Promise<Record<string, string>> }) {
  const [{ projectId, workflowId }, q] = await Promise.all([params, searchParams]);
  const { ctx } = await requireProject(projectId);
  const isNew = workflowId === "new";
  if (!isNew && !isUuid(workflowId)) notFound();
  const w = isNew ? null : await workflow(ctx, workflowId).catch(() => notFound());
  const [prompts, people, own, runs] = await Promise.all([
    promptsToWriteFor(ctx),
    owners(ctx),
    memories(ctx, "skill"),
    w ? workflowRuns(ctx, { workflowId, batch: q.batch, limit: q.batch ? 100 : 20 }) : [],
  ]);
  const can = ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only";
  const columns = w?.trigger.type === "manual" ? w.trigger.columns : [];
  const busy = runs.some((r) => ["queued", "running"].includes(r.status));
  return (
    <>
      <PageHeader title={w?.name ?? "New workflow"} intro={w ? `${whenText(w.trigger)}. Uses ${creditsFor(w.steps)} action credits each time.` : "Choose when it runs, then add the steps."}>
        <TextLink href={`/p/${projectId}/actions/workflows`}>All workflows</TextLink>
      </PageHeader>
      <Stack className="space-y-6">
        {w && !w.enabled && <Notice tone="warn">This is switched off, so it will not start by itself.</Notice>}
        {w && can && (
          <Card title="Run it now">
            <ActionForm action={runNow.bind(null, projectId, workflowId)} className="space-y-3">
              {columns.length > 0 && (
                <Field
                  label="Rows"
                  name="rows"
                  hint={`One run for each line, up to 100. Paste from a spreadsheet, or put ${columns.length > 1 ? "a | between" : "one"} ${columns.join(" and ")}${columns.length > 1 ? "" : " on each line"}.`}
                >
                  <Textarea name="rows" rows={5} required className="font-mono text-sm" placeholder={columns.join(" | ")} />
                </Field>
              )}
              {w.trigger.type === "event" && <p className="text-sm text-muted">This normally starts by itself. Running it by hand leaves the event details blank.</p>}
              <Submit pending="Starting…">Run</Submit>
            </ActionForm>
          </Card>
        )}
        {w && runs.length > 0 && (
          <Card title={q.batch ? "This batch" : "Runs"} action={q.batch ? <TextLink href={`/p/${projectId}/actions/workflows/${workflowId}`}>All runs</TextLink> : undefined}>
            {busy && <Refresh seconds={5} />}
            {q.batch ? (
              <RunGrid projectId={projectId} runs={[...runs]} can={can} />
            ) : (
              <ul className="divide-y divide-line">
                {runs.map((r) => (
                  <Run key={r.id} projectId={projectId} r={r} can={can} />
                ))}
              </ul>
            )}
          </Card>
        )}
        {can && !q.batch && (
          <section aria-label="Set up">
            {w && <h2 className="mb-3 text-xl">Change it</h2>}
            <WorkflowEditor
              action={keepWorkflow.bind(null, projectId, w ? workflowId : null)}
              name={w?.name ?? ""}
              trigger={w?.trigger ?? { type: "manual", columns: [] }}
              steps={w?.steps ?? []}
              kinds={Object.entries(STEPS).map(([kind, s]) => ({ kind: kind as keyof typeof STEPS, ...s }))}
              events={Object.entries(EVENTS).map(([value, label]) => ({ value, label }))}
              skills={[...new Set([...own.map((s) => s.name as string), ...SKILLS.map((s) => s.name)])]}
              prompts={prompts.map((p) => ({ value: p.id, label: p.text }))}
              people={people.map((p) => ({ value: p.id, label: p.name ?? p.email }))}
              content={Object.entries(KINDS)
                .filter(([k]) => k !== "comparison")
                .map(([value, label]) => ({ value, label }))}
              credits={{ look_up: creditCost("agent_message"), write: creditCost("workflow_step"), ...Object.fromEntries(Object.entries(COST).map(([k, a]) => [`content:${k}`, creditCost(a)])) }}
            />
          </section>
        )}
        {w && can && (
          <ActionForm action={changeWorkflow.bind(null, projectId, workflowId)} className="flex gap-2">
            <Submit small variant="secondary" name="do" value={w.enabled ? "off" : "on"}>
              {w.enabled ? "Switch off" : "Switch on"}
            </Submit>
            <Submit small variant="danger" name="do" value="delete" confirm={`Delete “${w.name}” and its results?`}>
              Delete
            </Submit>
          </ActionForm>
        )}
      </Stack>
    </>
  );
}
