import type { Metadata } from "next";
import { editEndpoint, newApiKey, newEndpoint, removeApiKey, removeOrg, saveOrg, saveSso } from "@/app/actions/org";
import { ActionForm, Submit } from "@/components/form";
import { Badge, ButtonLink, Card, Check, Field, Input, PageHeader, Select, Stack, Table, Td, TextLink } from "@/components/ui";
import { canRead } from "@/lib/access";
import { comingSoon } from "@/lib/features";
import { ago, date } from "@/lib/format";
import { requireOrg, workspacesOf } from "@/services/auth";
import { apiKeys } from "@/services/organisations";
import { endpoints } from "@/services/webhooks";

export const metadata: Metadata = { title: "Workspace settings" };
export default async function Settings({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const { user, ctx } = await requireOrg(orgId);
  const o = ctx.organisation;
  const admin = ctx.role === "owner" || ctx.role === "admin";
  const open = canRead(ctx.access);
  const [keys, hooks, spaces] = await Promise.all([open ? apiKeys(ctx) : [], open ? endpoints(ctx) : [], workspacesOf(user.id)]);
  const projects = spaces.find((w) => w.id === orgId)?.projects ?? [];
  if (!admin) return <PageHeader title="Workspace settings" intro="Only an owner or admin can change these." />;
  const max = ctx.access.plan.retentionMonths || 12;
  return (
    <>
      <PageHeader title="Workspace settings" />
      <Stack>
        <Card title="General">
          <ActionForm action={saveOrg.bind(null, orgId)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Workspace name" name="name">
                <Input name="name" defaultValue={o.name} required maxLength={120} />
              </Field>
              <Field label="Billing email" name="billingEmail" hint="Trial reminders, invoices and account notices go here.">
                <Input name="billingEmail" type="email" defaultValue={o.billing_email ?? ""} required />
              </Field>
              <Field label="Reporting currency" name="currency">
                <Select name="currency" defaultValue={o.currency} options={["GBP", "USD", "EUR", "AUD", "CAD", "NZD", "SEK", "DKK", "PLN"]} />
              </Field>
              <Field label="Keep data for (months)" name="retention" hint={`Leave empty for your plan's full ${max} months. Older data is deleted every night.`}>
                <Input name="retention" type="number" min={1} max={max} defaultValue={o.retention_months ?? ""} />
              </Field>
            </div>
            <Submit>Save</Submit>
          </ActionForm>
        </Card>
        {open && (
          <Card title="API keys" note="For the REST API, the MCP server and Looker Studio. Treat a key like a password.">
            {keys.length > 0 && (
              <Table caption="API keys" head={["Name", "Key", "Access", "Last used", ""]}>
                {keys.map((k) => (
                  <tr key={k.id}>
                    <Td>{k.name}</Td>
                    <Td className="font-mono text-sm">{k.prefix}…</Td>
                    <Td>
                      {k.scopes.includes("write") ? "Read and write" : "Read only"}
                      {k.project_ids && `, ${k.project_ids.length} project${k.project_ids.length > 1 ? "s" : ""}`}
                    </Td>
                    <Td>{k.last_used_at ? ago(k.last_used_at) : "Never"}</Td>
                    <Td>
                      <ActionForm action={removeApiKey.bind(null, orgId, k.id)}>
                        <Submit small variant="danger" confirm="Anything using this key will stop working. Continue?">
                          Revoke
                        </Submit>
                      </ActionForm>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
            <ActionForm action={newApiKey.bind(null, orgId)} className="mt-4 space-y-3" resetOnOk>
              <Field label="Name for the new key" name="keyName">
                <Input name="name" id="keyName" placeholder="Looker Studio" required maxLength={80} />
              </Field>
              <Check name="write" label="Let this key add and change prompts, not just read" />
              {projects.length > 1 && (
                <fieldset>
                  <legend className="text-sm text-muted">Limit to these projects (none ticked means all)</legend>
                  {projects.map((p) => (
                    <Check key={p.id} name="projects" value={p.id} label={p.name} />
                  ))}
                </fieldset>
              )}
              <Submit>Create key</Submit>{" "}
              <TextLink href="/docs/api" className="ml-2">
                API guide
              </TextLink>
            </ActionForm>
          </Card>
        )}
        {open && (
          <Card title="Slack and webhooks" note="Where alerts go, besides email.">
            {hooks.length > 0 && (
              <Table caption="Slack and webhook addresses" head={["Type", "Sent to", "Status", ""]}>
                {hooks.map((h) => (
                  <tr key={h.id}>
                    <Td>{h.kind === "slack" ? "Slack" : "Webhook"}</Td>
                    <Td>{h.url_hint}</Td>
                    <Td>{h.disabled_at ? <Badge tone="bad">Switched off after 10 failures</Badge> : <Badge tone="good">On</Badge>}</Td>
                    <Td>
                      <ActionForm action={editEndpoint.bind(null, orgId, h.id)} className="flex gap-2">
                        <Submit small variant="secondary" name="do" value="test">
                          Send a test
                        </Submit>
                        <Submit small variant="danger" name="do" value="remove">
                          Remove
                        </Submit>
                      </ActionForm>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
            <ActionForm action={newEndpoint.bind(null, orgId)} className="mt-4 grid gap-3 sm:grid-cols-[auto_1fr_auto] sm:items-end" resetOnOk>
              <Field label="Type" name="kind">
                <Select
                  name="kind"
                  options={[
                    { value: "slack", label: "Slack" },
                    { value: "webhook", label: "Webhook" },
                  ]}
                />
              </Field>
              <Field label="Address" name="url">
                <Input name="url" type="url" placeholder="https://hooks.slack.com/services/…" required />
              </Field>
              <Submit>Add</Submit>
            </ActionForm>
          </Card>
        )}
        {comingSoon("sso") ? (
          <Card title="Single sign-on" note="Let your team sign in with your company's identity provider." action={<Badge>Coming soon</Badge>}>
            <p className="text-muted">We are testing this before we offer it.</p>
          </Card>
        ) : (
          <Card title="Single sign-on" note="Let your team sign in with your company's identity provider, using SAML.">
            <ActionForm action={saveSso.bind(null, orgId)} className="space-y-3">
              <Field
                label="Company email domain"
                name="domain"
                hint="You must have verified this domain first. After saving, email us your identity provider's metadata link and we will finish the connection."
              >
                <Input name="domain" defaultValue={o.sso_domain ?? ""} placeholder="yourcompany.com" />
              </Field>
              <Check name="required" defaultChecked={o.sso_required} label="Require it for everyone except owners" />
              <Submit variant="secondary">Save</Submit>
            </ActionForm>
          </Card>
        )}
        <Card title="Your data">
          <p className="mb-4 text-muted">Download everything we hold for this workspace as a set of files. It works even without a live plan.</p>
          <ButtonLink variant="secondary" href={`/api/export/workspace?org=${orgId}`} prefetch={false}>
            Export everything
          </ButtonLink>
        </Card>
        {ctx.role === "owner" && (
          <Card title="Delete this workspace" className="border-bad">
            <p className="mb-4 text-muted">This cancels your plan and deletes every project, answer and report straight away. It cannot be undone. Workspace created {date(o.created_at)}.</p>
            <ActionForm action={removeOrg.bind(null, orgId)} className="space-y-3">
              <Field
                label={
                  <>
                    Type <strong>{o.name}</strong> to confirm
                  </>
                }
                name="confirm"
              >
                <Input name="confirm" required autoComplete="off" />
              </Field>
              <Submit variant="danger">Delete for good</Submit>
            </ActionForm>
          </Card>
        )}
      </Stack>
    </>
  );
}
