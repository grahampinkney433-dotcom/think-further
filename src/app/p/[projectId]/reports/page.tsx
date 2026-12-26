import type { Metadata } from "next";
import { dropReport, keepBrief, keepReport, keepRule, makePdf, newDashboard, readAlerts, sendReportNow, unshare } from "@/app/actions/report";
import { link } from "@/components/data";
import { ActionForm, Submit } from "@/components/form";
import { Badge, ButtonLink, Card, Check, EmptyState, Field, Grid, Input, More, Notice, PageHeader, Select, Stack, Table, Tabs, Td, Textarea, TextLink } from "@/components/ui";
import type { Row } from "@/lib/db";
import { ago, date, isoDay, plural } from "@/lib/format";
import { ALERTS, type AlertKind, alertEvents, alertRules } from "@/services/alerts";
import { requireProject } from "@/services/auth";
import type { Ctx } from "@/services/context";
import { dashboards, TEMPLATES, WIDGETS } from "@/services/dashboards";
import { datasetsFor } from "@/services/exports";
import { facets, lastDays } from "@/services/measure";
import { CADENCES, reports, runs, templateSections } from "@/services/reports";
import { shares } from "@/services/shares";
import { endpoints } from "@/services/webhooks";

export const metadata: Metadata = { title: "Reports" };
type Props = { ctx: Ctx; base: string; edit: boolean };

export default async function Reports({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const q = await searchParams;
  const base = `/p/${projectId}`;
  const team = ctx.role !== "client";
  const tabs = [
    ["", "Dashboards"],
    ...(team
      ? [
          ["reports", "Emailed reports"],
          ["alerts", "Alerts"],
          ["download", "Download data"],
        ]
      : []),
  ];
  const view = tabs.some(([k]) => k === q.view) ? (q.view ?? "") : "";
  const props = { ctx, base, edit: ["owner", "admin", "editor"].includes(ctx.role) };
  return (
    <>
      <PageHeader title="Reports" intro="Share results with your team or a client, by link, by email or as a file." />
      <Tabs label="Reports" current={view} items={tabs.map(([key, label]) => ({ key, label, href: link(`${base}/reports`, { view: key }) }))} />
      {view === "reports" ? <Emailed {...props} open={q.open} /> : view === "alerts" ? <Alerts {...props} /> : view === "download" ? <Downloads {...props} /> : <Dashboards {...props} />}
    </>
  );
}

async function Dashboards({ ctx, base, edit }: Props) {
  const [list, links] = await Promise.all([dashboards(ctx), ctx.role === "client" ? [] : shares(ctx)]);
  return (
    <Stack className="space-y-6">
      {list.length ? (
        <Grid cols={3}>
          {list.map((d) => (
            <Card key={d.id} title={<TextLink href={`${base}/reports/${d.id}`}>{d.name}</TextLink>} note={`${d.config.widgets.length} blocks. Changed ${ago(d.updated_at)}.`} />
          ))}
        </Grid>
      ) : (
        <EmptyState title="No dashboards yet">A dashboard holds the blocks you choose, in the order you choose. You can share it with a link.</EmptyState>
      )}
      {edit && (
        <Card title="Make a dashboard" note="Start from a layout. You can change everything afterwards.">
          <ActionForm action={newDashboard.bind(null, ctx.projectId)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" name="name">
                <Input name="name" maxLength={80} placeholder="Monthly client review" />
              </Field>
              <Field label="Start from" name="template">
                <Select
                  name="template"
                  defaultValue={ctx.project.kind === "pitch" ? "pitch" : "overview"}
                  options={Object.entries(TEMPLATES).map(([value, t]) => ({ value, label: `${t.name}: ${t.for}` }))}
                />
              </Field>
            </div>
            <Submit pending="Making it…">Make dashboard</Submit>
          </ActionForm>
        </Card>
      )}
      {links.length > 0 && (
        <Card title="Shared links" note="Anyone with a link can see that dashboard until it ends or you switch it off.">
          <Table caption="Shared links" head={["Name", "Dashboard", "Ends", "Password", "Revenue", "Opened", ""]}>
            {links.map((s) => (
              <tr key={s.id}>
                <Td className="font-medium">{s.name}</Td>
                <Td>
                  <TextLink href={`${base}/reports/${s.dashboard_id}`}>{s.dashboard}</TextLink>
                </Td>
                <Td>{s.expires_at ? s.expires_at < new Date() ? <Badge tone="warn">Ended</Badge> : date(s.expires_at) : "Never"}</Td>
                <Td>{s.locked ? "Yes" : "No"}</Td>
                <Td>{s.show_revenue ? "Shown" : "Hidden"}</Td>
                <Td>{s.views ? `${s.views} times, last ${ago(s.last_viewed_at)}` : "Not yet"}</Td>
                <Td>
                  {edit && (
                    <ActionForm action={unshare.bind(null, ctx.projectId, s.id)}>
                      <Submit small variant="danger" confirm="Anyone using this link will lose access. Continue?">
                        Switch off
                      </Submit>
                    </ActionForm>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </Stack>
  );
}

function ReportForm({ r, projectId, topics }: { r?: Row; projectId: string; topics: string[] }) {
  const id = r?.id ?? "new";
  const chosen: string[] = r?.sections ?? templateSections("client");
  return (
    <ActionForm action={keepReport.bind(null, projectId, r?.id ?? null)} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" name={`name-${id}`}>
          <Input name="name" id={`name-${id}`} defaultValue={r?.name ?? "AI visibility report"} required maxLength={80} />
        </Field>
        <Field label="How often" name={`cadence-${id}`}>
          <Select name="cadence" id={`cadence-${id}`} defaultValue={r?.cadence ?? "monthly"} options={Object.entries(CADENCES).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Send to" name={`to-${id}`} hint="One email address per line, up to 25. They do not need an account.">
          <Textarea name="recipients" id={`to-${id}`} rows={3} defaultValue={(r?.recipients ?? []).join("\n")} />
        </Field>
        <Field label="Opening words" name={`intro-${id}`} hint="Shown at the top of the email and the PDF.">
          <Textarea name="intro" id={`intro-${id}`} rows={3} maxLength={1500} defaultValue={r?.intro ?? ""} />
        </Field>
        {topics.length > 1 && (
          <Field label="Only one topic" name={`topic-${id}`}>
            <Select name="topic" id={`topic-${id}`} defaultValue={r?.filter?.topic ?? ""} options={[{ value: "", label: "All topics" }, ...topics.map((t) => ({ value: t, label: t }))]} />
          </Field>
        )}
      </div>
      <fieldset>
        <legend className="mb-1 font-medium">What to include</legend>
        <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(WIDGETS)
            .filter(([k]) => k !== "text")
            .map(([k, w]) => (
              <Check key={k} name="sections" value={k} label={w.name} defaultChecked={chosen.includes(k)} />
            ))}
        </div>
      </fieldset>
      <div>
        <Check name="revenue" label="Include money figures" defaultChecked={r?.include_revenue ?? true} />
        <Check name="pdf" label="Attach the PDF" defaultChecked={r?.attach_pdf ?? true} />
        <Check name="enabled" label="Switched on" defaultChecked={r?.enabled ?? true} />
      </div>
      <Submit>{r ? "Save changes" : "Set up this report"}</Submit>
    </ActionForm>
  );
}
async function Emailed({ ctx, base, edit, open }: Props & { open?: string }) {
  const [all, { topics }, past] = await Promise.all([reports(ctx), facets(ctx), runs(ctx, undefined, 60)]);
  const brief = all.find((r) => r.kind === "brief");
  const list = all.filter((r) => r.kind === "report");
  return (
    <Stack className="space-y-6">
      <Card
        title="Monday brief"
        note="One short email every Monday: what changed, what it is worth, and three jobs for the week."
        action={<Badge tone={brief?.enabled && brief.recipients.length ? "good" : "neutral"}>{brief?.enabled && brief.recipients.length ? "On" : "Off"}</Badge>}
      >
        {edit ? (
          <ActionForm action={keepBrief.bind(null, ctx.projectId)} className="space-y-3">
            <Field label="Send it to" name="brief-to" hint="One email address per line.">
              <Textarea name="recipients" id="brief-to" rows={2} defaultValue={(brief?.recipients ?? []).join("\n")} />
            </Field>
            <Check name="enabled" label="Send it every Monday" defaultChecked={brief?.enabled ?? true} />
            <Submit>Save</Submit>
          </ActionForm>
        ) : (
          <p className="text-muted">{brief?.recipients.length ? `Goes to ${plural(brief.recipients.length, "person", "people")}.` : "Nobody gets it yet."}</p>
        )}
      </Card>
      <section aria-labelledby="your-reports" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="your-reports" className="text-xl">
            Your reports
          </h2>
          <TextLink href={`${base}/settings/branding`}>Your logo, colours and sender name</TextLink>
        </div>
        {list.length === 0 && <EmptyState title="No reports yet">A report is a branded PDF and email, sent on a schedule to anyone you like.</EmptyState>}
        {list.map((r) => (
          <Card
            key={r.id}
            id={`r-${r.id}`}
            title={r.name}
            note={`${CADENCES[r.cadence as keyof typeof CADENCES]}. ${r.recipients.length ? `Goes to ${plural(r.recipients.length, "person", "people")}.` : "No one is on the list yet."} ${r.last_sent_for ? `Last sent for the period to ${date(r.last_sent_for)}.` : "Not sent yet."}`}
            action={r.enabled ? <Badge tone="good">On</Badge> : <Badge>Off</Badge>}
          >
            <div className="flex flex-wrap items-start gap-2">
              {edit && (
                <>
                  <ActionForm action={makePdf.bind(null, ctx.projectId, r.id)}>
                    <Submit small variant="secondary" pending="Making the PDF…">
                      Open the PDF
                    </Submit>
                  </ActionForm>
                  <ActionForm action={sendReportNow.bind(null, ctx.projectId, r.id)}>
                    <Submit small variant="secondary" pending="Sending…" confirm={`Send this to ${plural(r.recipients.length, "person", "people")} now?`}>
                      Send now
                    </Submit>
                  </ActionForm>
                  <ActionForm action={dropReport.bind(null, ctx.projectId, r.id)}>
                    <Submit small variant="danger" confirm={`Remove “${r.name}” and its past copies?`}>
                      Remove
                    </Submit>
                  </ActionForm>
                </>
              )}
            </div>
            {past.some((x) => x.report_id === r.id) && (
              <More summary="Past copies">
                <ul className="mt-2 space-y-1">
                  {past
                    .filter((x) => x.report_id === r.id)
                    .slice(0, 12)
                    .map((x) => (
                      <li key={x.id}>
                        <a href={`/api/reports/${x.id}?project=${ctx.projectId}`} className="text-link underline">
                          {date(x.from)} to {date(x.to)} (PDF)
                        </a>{" "}
                        <span className="text-sm text-muted">
                          {x.deliveries.length ? `sent to ${x.deliveries.filter((d: Row) => d.status === "sent").length} of ${x.deliveries.length}` : "not emailed"}
                        </span>
                      </li>
                    ))}
                </ul>
              </More>
            )}
            {edit && (
              <details className="mt-3" open={open === r.id}>
                <summary className="text-sm font-medium text-link">Change this report</summary>
                <div className="mt-4">
                  <ReportForm r={r} projectId={ctx.projectId} topics={topics} />
                </div>
              </details>
            )}
          </Card>
        ))}
        {edit && (
          <Card title="Set up a report">
            <ReportForm projectId={ctx.projectId} topics={topics} />
          </Card>
        )}
      </section>
    </Stack>
  );
}

async function Alerts({ ctx, edit }: Props) {
  const [rules, events, hooks] = await Promise.all([alertRules(ctx), alertEvents(ctx), endpoints(ctx)]);
  const slack = hooks.some((h) => h.kind === "slack" && !h.disabled_at),
    web = hooks.some((h) => h.kind === "webhook" && !h.disabled_at);
  const fresh = events.filter((e) => !e.read_at).length;
  return (
    <Stack className="space-y-6">
      <Card
        title="What has happened"
        action={
          fresh > 0 &&
          edit && (
            <ActionForm action={readAlerts.bind(null, ctx.projectId)}>
              <Submit small variant="secondary">
                Mark {fresh} as read
              </Submit>
            </ActionForm>
          )
        }
      >
        {events.length ? (
          <ul className="divide-y divide-line">
            {events.map((e) => (
              <li key={e.id} className="py-3">
                <p className="font-medium">
                  {!e.read_at && <Badge tone="beam">New</Badge>} {e.link ? <TextLink href={e.link}>{e.title}</TextLink> : e.title}
                </p>
                <p className="mt-1 text-muted [overflow-wrap:anywhere]">{e.detail}</p>
                <p className="mt-1 text-sm text-muted">
                  {ago(e.created_at)}
                  {e.deliveries.length > 0 && `. Told ${e.deliveries.filter((d: Row) => d.ok).length} of ${e.deliveries.length} places.`}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">Nothing yet. We look once a day, after the morning's answers are in.</p>
        )}
      </Card>
      {!slack && !web && (
        <Notice title="Slack and other tools">
          Add a Slack or webhook address in <TextLink href={`/o/${ctx.organisationId}/settings`}>Workspace settings</TextLink>, then switch it on for any alert below.
        </Notice>
      )}
      <Grid>
        {(Object.keys(ALERTS) as AlertKind[]).map((k) => {
          const a = ALERTS[k],
            r = rules.find((x) => x.kind === k);
          return (
            <Card key={k} title={a.name} note={a.help} action={r?.enabled ? <Badge tone="good">On</Badge> : <Badge>Off</Badge>}>
              {edit && (
                <More summary="Change">
                  <ActionForm action={keepRule.bind(null, ctx.projectId, k)} className="mt-3 space-y-3">
                    <Check name="enabled" label="Tell me about this" defaultChecked={r?.enabled ?? true} />
                    {a.threshold && (
                      <Field label={a.threshold.label} name={`t-${k}`}>
                        <Input
                          name="threshold"
                          id={`t-${k}`}
                          type="number"
                          min={a.threshold.min}
                          max={a.threshold.max}
                          defaultValue={r?.threshold ? Number(r.threshold) : a.threshold.default}
                          className="max-w-28"
                        />
                      </Field>
                    )}
                    <fieldset>
                      <legend className="mb-1 font-medium">How</legend>
                      <Check name="channels" value="email" label="Email" defaultChecked={r?.channels.includes("email") ?? true} />
                      <Check name="channels" value="slack" label={slack ? "Slack" : "Slack (add it in Workspace settings first)"} disabled={!slack} defaultChecked={r?.channels.includes("slack")} />
                      <Check
                        name="channels"
                        value="webhook"
                        label={web ? "Webhook" : "Webhook (add it in Workspace settings first)"}
                        disabled={!web}
                        defaultChecked={r?.channels.includes("webhook")}
                      />
                    </fieldset>
                    <Field label="Email addresses" name={`e-${k}`} hint="One per line.">
                      <Textarea name="emails" id={`e-${k}`} rows={2} defaultValue={(r?.emails ?? []).join("\n")} />
                    </Field>
                    <Submit small>Save</Submit>
                  </ActionForm>
                </More>
              )}
            </Card>
          );
        })}
      </Grid>
    </Stack>
  );
}

async function Downloads({ ctx }: Props) {
  const d = lastDays(90);
  return (
    <Stack className="space-y-6">
      <Card title="Download a table" note="CSV opens in Excel and Google Sheets. JSON is for developers.">
        <Table caption="Tables to download" head={["Table", "What is in it", "Last 28 days", "Last 90 days", "Last 12 months"]}>
          {datasetsFor(ctx).map(([k, t]) => (
            <tr key={k}>
              <Td className="font-medium">{t.name}</Td>
              <Td className="min-w-56 text-muted">{t.help}</Td>
              {["28", "90", "365"].map((r) => (
                <Td key={r} className="whitespace-nowrap">
                  {["csv", "json"].map((format) => (
                    <a
                      key={format}
                      href={link(`/api/export/data/${ctx.projectId}/${k}`, { range: r, format })}
                      className="mr-3 text-link underline"
                      aria-label={`${t.name}, last ${r} days, ${format.toUpperCase()}`}
                      download
                    >
                      {format.toUpperCase()}
                    </a>
                  ))}
                </Td>
              ))}
            </tr>
          ))}
        </Table>
        <p className="mt-3 text-sm text-muted">Answer wording is not included, because our data suppliers let us show it here but not pass it on.</p>
      </Card>
      <Card title="Pick your own dates">
        <DateDownload ctx={ctx} from={d.from} />
      </Card>
      <Card title="Connect another tool" note="These use an API key from Workspace settings.">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <TextLink href="/docs/looker-studio">Looker Studio</TextLink>: put your results in a Google report.
          </li>
          <li>
            <TextLink href="/docs/mcp">Your own AI assistant</TextLink>: ask questions about your results in any tool that supports MCP.
          </li>
          <li>
            <TextLink href="/docs/api">REST API</TextLink>: for developers.
          </li>
        </ul>
        <div className="mt-4">
          <ButtonLink variant="secondary" href={`/o/${ctx.organisationId}/settings`}>
            Get an API key
          </ButtonLink>
        </div>
      </Card>
    </Stack>
  );
}
function DateDownload({ ctx, from }: { ctx: Ctx; from: string }) {
  return (
    <form method="get" action={`/api/export/data/${ctx.projectId}`} className="flex flex-wrap items-end gap-3">
      <Field label="Table" name="dataset">
        <Select name="dataset" options={datasetsFor(ctx).map(([value, t]) => ({ value, label: t.name }))} />
      </Field>
      <Field label="From" name="from">
        <Input name="from" type="date" defaultValue={from} required />
      </Field>
      <Field label="To" name="to">
        <Input name="to" type="date" defaultValue={isoDay()} required />
      </Field>
      <Field label="Format" name="format">
        <Select
          name="format"
          options={[
            { value: "csv", label: "CSV" },
            { value: "json", label: "JSON" },
          ]}
        />
      </Field>
      <Submit variant="secondary" pending="Download">
        Download
      </Submit>
    </form>
  );
}
