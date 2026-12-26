import type { Metadata } from "next";
import { changeWorkflow, keepRoutine } from "@/app/actions/workflows";
import { ActionForm, Submit } from "@/components/form";
import { Badge, ButtonLink, Card, EmptyState, Field, Grid, Input, Select, Stack, Table, Td, Textarea, TextLink } from "@/components/ui";
import { ago, plural } from "@/lib/format";
import { memories, SKILLS } from "@/services/assistant";
import { requireProject } from "@/services/auth";
import { creditsFor, STEPS, type Step, type Trigger, whenText, workflows } from "@/services/workflows";
import { ActionTabs } from "../tabs";
import { RunBadge } from "./runs";

export const metadata: Metadata = { title: "Workflows" };
export default async function Workflows({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { ctx, user } = await requireProject(projectId);
  const [list, own] = await Promise.all([workflows(ctx), memories(ctx, "skill")]);
  const can = ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only";
  const here = `/p/${projectId}/actions/workflows`;
  const skills = [...new Set([...own.map((s) => s.name as string), ...SKILLS.map((s) => s.name)])];
  return (
    <>
      <ActionTabs projectId={projectId} current="workflows" />
      <Stack className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="max-w-2xl text-muted">
            Set up a job once and let it run. A workflow is a list of steps, and can stop for a person to approve. A routine is one job that the assistant does on a schedule and emails to you.
          </p>
          {can && <ButtonLink href={`${here}/new`}>New workflow</ButtonLink>}
        </div>
        {list.length ? (
          <Card title="Yours">
            <Table caption="Workflows and routines" head={["Name", "Runs", "Steps", "Credits each time", "Last run", ""]}>
              {list.map((w) => (
                <tr key={w.id}>
                  <Td>
                    <TextLink href={`${here}/${w.id}`} className="font-medium">
                      {w.name}
                    </TextLink>
                    <span className="mt-1 block">
                      <Badge>{w.kind === "routine" ? "Routine" : "Workflow"}</Badge> {!w.enabled && <Badge tone="warn">Off</Badge>}
                    </span>
                  </Td>
                  <Td>{whenText(w.trigger as Trigger)}</Td>
                  <Td>{(w.steps as Step[]).map((s) => STEPS[s.kind].name).join(", then ")}</Td>
                  <Td>{creditsFor(w.steps as Step[])}</Td>
                  <Td>
                    {w.last ? (
                      <>
                        <RunBadge status={w.last.status} /> <span className="block text-sm text-muted">{ago(w.last.created_at)}</span>
                      </>
                    ) : (
                      "Never"
                    )}
                  </Td>
                  <Td>
                    {can && (
                      <ActionForm action={changeWorkflow.bind(null, projectId, w.id)}>
                        <Submit small variant="quiet" name="do" value={w.enabled ? "off" : "on"}>
                          {w.enabled ? "Switch off" : "Switch on"}
                        </Submit>
                      </ActionForm>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        ) : (
          <EmptyState title="Nothing set up yet">Start with a routine: a short report on what changed, in your inbox every Monday.</EmptyState>
        )}
        {can && (
          <Card title="New routine" note="The assistant looks into your results, writes a report and emails it. It only reads: it never changes anything.">
            <ActionForm action={keepRoutine.bind(null, projectId, null)} className="space-y-4">
              <Grid>
                <Field label="Name" name="name" hint="Used as the email subject.">
                  <Input name="name" required maxLength={100} placeholder="Monday competitor report" />
                </Field>
                <Field label="How often" name="every">
                  <Select
                    name="every"
                    defaultValue="week"
                    options={[
                      { value: "day", label: "Every morning" },
                      { value: "week", label: "Every Monday morning" },
                      { value: "month", label: "On the 1st of each month" },
                    ]}
                  />
                </Field>
                <Field label="Use a skill" name="skill">
                  <Select name="skill" options={[{ value: "", label: "None. I will describe it." }, ...skills.map((s) => ({ value: s, label: s }))]} />
                </Field>
                <Field label="Send to" name="to" hint="People on your team, with commas between them.">
                  <Input name="to" required defaultValue={user.email} />
                </Field>
              </Grid>
              <Field label="What should it look into?" name="ask" hint="Leave blank if you chose a skill and have nothing to add.">
                <Textarea name="ask" rows={3} maxLength={1500} />
              </Field>
              <p className="text-sm text-muted">Uses {plural(creditsFor([{ kind: "look_up", ask: "" }]), "action credit")} each time.</p>
              <Submit>Save routine</Submit>
            </ActionForm>
          </Card>
        )}
      </Stack>
    </>
  );
}
