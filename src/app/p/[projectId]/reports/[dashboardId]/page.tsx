import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { dropDashboard, keepDashboard, shareIt, unshare } from "@/app/actions/report";
import { Blocks } from "@/components/block";
import { DashboardEditor } from "@/components/dashboard-editor";
import { Filters, link, queryOf } from "@/components/data";
import { ActionForm, Submit } from "@/components/form";
import { Badge, ButtonLink, Card, Check, EmptyState, Field, Input, More, PageHeader, Select, Stack, Table, Td, TextLink, Updated } from "@/components/ui";
import { ago, date } from "@/lib/format";
import { isUuid, requireProject } from "@/services/auth";
import { blocksFor, dashboard, dashboardFilter, WIDGETS } from "@/services/dashboards";
import { facets, lastUpdated, METRIC_LABELS } from "@/services/measure";
import { shares } from "@/services/shares";

export const metadata: Metadata = { title: "Dashboard" };
export default async function Dashboard({ params, searchParams }: { params: Promise<{ projectId: string; dashboardId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId, dashboardId } = await params;
  const { ctx } = await requireProject(projectId);
  const q = await searchParams;
  const d = isUuid(dashboardId) ? await dashboard(ctx, dashboardId).catch(() => null) : null;
  if (!d) notFound();
  const base = `/p/${projectId}`,
    here = `${base}/reports/${dashboardId}`;
  const edit = ["owner", "admin", "editor"].includes(ctx.role);
  // Choices made on the page win over the saved ones, and a cleared box means “all”.
  const changed = Object.keys(q).some((k) => k !== "edit");
  const f = dashboardFilter(changed ? { ...d.config, filter: {} } : d.config, q);
  if (q.edit && edit)
    return (
      <>
        <PageHeader title={`Change “${d.name}”`}>
          <ButtonLink variant="quiet" href={here}>
            Back without saving
          </ButtonLink>
        </PageHeader>
        <DashboardEditor
          action={keepDashboard.bind(null, projectId, dashboardId)}
          name={d.name}
          widgets={d.config.widgets}
          filter={{ ...queryOf(f) } as Record<string, string | undefined>}
          choices={Object.entries(WIDGETS).map(([key, w]) => ({ key, name: w.name, help: w.help, metric: w.metric }))}
          metrics={Object.entries(METRIC_LABELS).map(([value, label]) => ({ value, label }))}
        />
      </>
    );
  const [blocks, fc, at, links] = await Promise.all([blocksFor(ctx, f, d.config.widgets, ctx.role !== "client"), facets(ctx), lastUpdated(ctx), ctx.role === "client" ? [] : shares(ctx, dashboardId)]);
  return (
    <>
      <PageHeader title={d.name} intro={`${date(f.from)} to ${date(f.to)}`} eyebrow={<TextLink href={`${base}/reports`}>Reports</TextLink>}>
        <Updated at={at && ago(at)} />
        {edit && (
          <ButtonLink variant="secondary" href={link(here, changed ? queryOf(f) : {}, { edit: "1" })}>
            Change layout
          </ButtonLink>
        )}
      </PageHeader>
      <Filters filter={f} engines={ctx.project.engines} facets={fc} />
      {blocks.length ? (
        <Blocks blocks={blocks} />
      ) : (
        <EmptyState title="This dashboard is empty" action={edit && <ButtonLink href={`${here}?edit=1`}>Add blocks</ButtonLink>}>
          Blocks about money stay hidden until you connect a shop or CRM, or upload a file.
        </EmptyState>
      )}
      {edit && (
        <Stack className="no-print mt-8">
          <Card title="Share this dashboard" note="People with the link see the live dashboard with your own logo and colours. They cannot change anything or see the rest of the app.">
            <ActionForm action={shareIt.bind(null, projectId, dashboardId)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Who is it for?" name="share-name" hint="Only you see this.">
                  <Input name="name" id="share-name" maxLength={80} placeholder="Acme, finance team" />
                </Field>
                <Field label="Stops working after" name="days">
                  <Select
                    name="days"
                    defaultValue="30"
                    options={[
                      { value: "7", label: "7 days" },
                      { value: "30", label: "30 days" },
                      { value: "90", label: "90 days" },
                      { value: "365", label: "1 year" },
                      { value: "", label: "Never" },
                    ]}
                  />
                </Field>
                <Field label="Password" name="share-password" hint="Leave empty for none. Send it separately.">
                  <Input name="password" id="share-password" type="text" autoComplete="off" minLength={6} maxLength={100} />
                </Field>
              </div>
              <Check name="revenue" label="Show money figures on this link" />
              <Submit pending="Making the link…">Make a link</Submit>
            </ActionForm>
            {links.length > 0 && (
              <div className="mt-5">
                <Table caption="Links to this dashboard" head={["Name", "Ends", "Password", "Money", "Opened", ""]}>
                  {links.map((s) => (
                    <tr key={s.id}>
                      <Td className="font-medium">{s.name}</Td>
                      <Td>{s.expires_at ? s.expires_at < new Date() ? <Badge tone="warn">Ended</Badge> : date(s.expires_at) : "Never"}</Td>
                      <Td>{s.locked ? "Yes" : "No"}</Td>
                      <Td>{s.show_revenue ? "Shown" : "Hidden"}</Td>
                      <Td>{s.views ? `${s.views} times` : "Not yet"}</Td>
                      <Td>
                        <ActionForm action={unshare.bind(null, projectId, s.id)}>
                          <Submit small variant="danger" confirm="Anyone using this link will lose access. Continue?">
                            Switch off
                          </Submit>
                        </ActionForm>
                      </Td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
            <p className="mt-4 text-sm text-muted">
              <TextLink href={`${base}/settings/branding`}>Change your logo and colours</TextLink>
            </p>
          </Card>
          <More summary="Remove this dashboard">
            <ActionForm action={dropDashboard.bind(null, projectId, dashboardId)} className="mt-2">
              <Submit variant="danger" confirm={`Remove “${d.name}”? Shared links to it stop working too.`}>
                Remove dashboard
              </Submit>
            </ActionForm>
          </More>
        </Stack>
      )}
    </>
  );
}
