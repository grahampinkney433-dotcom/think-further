import type { Metadata } from "next";
import { addProject, removeProject } from "@/app/actions/org";
import { ActionForm, Submit } from "@/components/form";
import { Badge, Card, EmptyState, Field, Input, PageHeader, Select, Stack, Table, Td, TextLink } from "@/components/ui";
import { canRead } from "@/lib/access";
import { locations } from "@/lib/config";
import { isoDay, money, percent, shortDate } from "@/lib/format";
import { requireOrg, workspacesOf } from "@/services/auth";
import { EMPTY_ROW, portfolio } from "@/services/portfolio";

export const metadata: Metadata = { title: "Overview" };
export default async function Overview({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const { user, ctx } = await requireOrg(orgId);
  const projects = (await workspacesOf(user.id)).find((w) => w.id === orgId)?.projects ?? [];
  const today = isoDay();
  const rows = canRead(ctx.access) ? await portfolio(user.id, projects) : projects.map((p) => ({ ...p, ...EMPTY_ROW }));
  const admin = ctx.role === "owner" || ctx.role === "admin";
  return (
    <>
      <PageHeader title={ctx.organisation.name} intro="Every brand in this workspace. Last 28 days." />
      <Stack>
        {projects.length ? (
          <Card>
            <Table caption="Projects" head={["Project", "Score", "Mention rate", "Change", "AI revenue", "Open jobs", "Alerts", ""]}>
              {rows.map((p) => (
                <tr key={p.id}>
                  <Td>
                    <TextLink href={`/p/${p.id}`}>{p.name}</TextLink>
                    {p.kind === "pitch" && (
                      <span className="ml-2">
                        <Badge tone="beam">{p.pitchEnds ? (p.pitchEnds < today ? "Pitch, tracking ended" : `Pitch until ${shortDate(p.pitchEnds)}`) : "Pitch"}</Badge>
                      </span>
                    )}
                    <span className="block text-sm text-muted">{p.domain}</span>
                  </Td>
                  <Td className="font-semibold">{p.score ?? "None yet"}</Td>
                  <Td>{percent(p.mentionRate?.value)}</Td>
                  <Td>
                    {p.change ? <Badge tone={p.change.up ? "good" : "bad"}>{`${p.change.up ? "Up" : "Down"} ${p.change.points} points`}</Badge> : <span className="text-muted">No clear change</span>}
                  </Td>
                  <Td>{p.revenue ? money(p.revenue.observed, p.revenue.currency) : <span className="text-muted">Not connected</span>}</Td>
                  <Td>{p.jobs ? <TextLink href={`/p/${p.id}/actions`}>{p.jobs}</TextLink> : 0}</Td>
                  <Td>{p.alerts ? <TextLink href={`/p/${p.id}/reports?view=alerts`}>{p.alerts} new</TextLink> : 0}</Td>
                  <Td>
                    {admin && (
                      <ActionForm action={removeProject.bind(null, orgId, p.id)}>
                        <Submit small variant="danger" confirm={`Archive ${p.name}? Tracking for it will stop.`}>
                          Archive
                        </Submit>
                      </ActionForm>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        ) : (
          <EmptyState title="No projects yet">Add the first brand below.</EmptyState>
        )}
        {admin && (
          <Card
            title="Add a project"
            note="A pitch project shows a prospect how they look in AI before they sign. It starts with your own logo and colours, tracks for two weeks, then stops by itself so it never uses up your clients' prompts."
          >
            <ActionForm action={addProject.bind(null, orgId)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Brand name" name="name">
                  <Input name="name" required maxLength={120} />
                </Field>
                <Field label="Website" name="domain">
                  <Input name="domain" required />
                </Field>
                <Field label="Main country" name="country">
                  <Select name="country" options={locations.map((l) => ({ value: l.country, label: l.name }))} />
                </Field>
                <Field label="Type" name="kind">
                  <Select
                    name="kind"
                    options={[
                      { value: "client", label: "Brand or client" },
                      { value: "pitch", label: "Pitch for a prospect" },
                    ]}
                  />
                </Field>
              </div>
              <Submit>Add project</Submit>
            </ActionForm>
          </Card>
        )}
      </Stack>
    </>
  );
}
