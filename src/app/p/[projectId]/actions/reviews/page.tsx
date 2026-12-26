import type { Metadata } from "next";
import { reviewContent } from "@/app/actions/workflows";
import { link } from "@/components/data";
import { ActionForm, AutoSelect, Submit } from "@/components/form";
import { Badge, Card, Stack, Table, Td, TextLink } from "@/components/ui";
import { ago, dateTime, plural } from "@/lib/format";
import { requireProject } from "@/services/auth";
import { KINDS } from "@/services/content";
import { owners } from "@/services/tasks";
import { actionWords, projectActivity, waiting } from "@/services/workflows";
import { ActionTabs } from "../tabs";
import { Run } from "../workflows/runs";

export const metadata: Metadata = { title: "Reviews and activity" };
const ACTOR: Record<string, string> = { system: "Alugence", api: "An API key", agent: "The assistant", share: "A shared link", stripe: "Stripe" };
export default async function Reviews({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const [{ ctx }, q] = await Promise.all([requireProject(projectId), searchParams]);
  const [w, log, people] = await Promise.all([waiting(ctx), projectActivity(ctx, { userId: q.who || undefined }), owners(ctx)]);
  const can = ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only";
  const n = w.runs.length + w.content.length;
  return (
    <>
      <ActionTabs projectId={projectId} current="reviews" />
      <Stack className="space-y-6">
        <Card title="Waiting for a person" note={n ? `${plural(n, "thing")} to look at. Nothing goes further until someone says yes.` : undefined}>
          {!n && <p className="text-muted">Nothing is waiting.</p>}
          {w.runs.length > 0 && (
            <ul className="divide-y divide-line">
              {w.runs.map((r) => (
                <Run key={r.id} projectId={projectId} r={r} can={can} />
              ))}
            </ul>
          )}
          {w.content.length > 0 && (
            <Table caption="Content to review" head={["Content", "Type", "Score", "Waiting since", ""]}>
              {w.content.map((c) => (
                <tr key={c.id}>
                  <Td>
                    <TextLink href={`/p/${projectId}/content/${c.id}`}>{c.title}</TextLink>
                    {c.brand_issues.length > 0 && (
                      <span className="block">
                        <Badge tone="warn">{plural(c.brand_issues.length, "thing")} to check</Badge>
                      </span>
                    )}
                  </Td>
                  <Td>{KINDS[c.kind as keyof typeof KINDS]}</Td>
                  <Td>{c.score}</Td>
                  <Td>{ago(c.updated_at)}</Td>
                  <Td>
                    {can && (
                      <ActionForm action={reviewContent.bind(null, projectId, c.id)}>
                        <div className="flex gap-2">
                          <Submit small name="do" value="yes">
                            Approve
                          </Submit>
                          <Submit small variant="secondary" name="do" value="no">
                            Send back
                          </Submit>
                        </div>
                      </ActionForm>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card
          title="Who did what"
          note="In this project, newest first. The record cannot be edited."
          action={
            people.length > 1 ? (
              <form method="get">
                <AutoSelect
                  name="who"
                  label="Person"
                  value={q.who ?? ""}
                  options={[{ value: "", label: "Everyone" }, ...people.map((p) => ({ value: p.id as string, label: (p.name ?? p.email) as string }))]}
                />
              </form>
            ) : undefined
          }
        >
          {log.length ? (
            <Table caption="Activity in this project" head={["When", "Who", "What", ""]}>
              {log.map((a) => (
                <tr key={a.id}>
                  <Td className="whitespace-nowrap">{dateTime(a.created_at)}</Td>
                  <Td>{a.actor === "agent" && a.who ? `${a.who}, with the assistant` : (a.who ?? ACTOR[a.actor] ?? "Former member")}</Td>
                  <Td>{actionWords(a.action)}</Td>
                  <Td className="max-w-sm truncate">
                    {a.target}
                    {a.detail?.note && <span className="block text-sm text-muted">“{a.detail.note}”</span>}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="text-muted">Nothing yet.</p>
          )}
          {["owner", "admin"].includes(ctx.role) && (
            <p className="mt-4 text-sm">
              <TextLink href={link(`/o/${ctx.organisationId}/activity`)}>Activity across the workspace</TextLink>
            </p>
          )}
        </Card>
      </Stack>
    </>
  );
}
