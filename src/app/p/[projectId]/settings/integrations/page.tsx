import type { Metadata } from "next";
import { connectKeys, pickAccount, removeConnection, syncNow, uploadData } from "@/app/actions/money";
import { ActionForm, Copy, Submit } from "@/components/form";
import { Badge, Card, Check, Field, Grid, Input, More, Notice, PageHeader, Select, Stack, TextLink } from "@/components/ui";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { messageOf } from "@/lib/errors";
import { comingSoon } from "@/lib/features";
import { ago } from "@/lib/format";
import { CONNECTORS, oauthReady } from "@/providers/integrations";
import type { Account, Connector } from "@/providers/integrations/types";
import { requireProject } from "@/services/auth";
import { accountsOf, IMPORTS, listIntegrations } from "@/services/integrations";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "Connections" };
const GROUPS = [
  ["analytics", "Analytics and search"],
  ["shop", "Your shop"],
  ["crm", "Customers and sales"],
  ["ads", "Adverts"],
  ["publish", "Where you publish"],
  ["tasks", "Tasks"],
] as const;
const Snippet = ({ label, code }: { label: string; code: string }) => (
  <div>
    <div className="mb-1 flex items-center justify-between gap-2">
      <p className="font-medium">{label}</p>
      <Copy text={code} />
    </div>
    {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable box must be reachable by keyboard */}
    <pre tabIndex={0} className="overflow-x-auto rounded-control bg-sunk p-3 text-sm">
      <code>{code}</code>
    </pre>
  </div>
);

export default async function Connections({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const [q, rows, [{ public_key: key }]] = await Promise.all([searchParams, listIntegrations(ctx), db()`select public_key from projects where id = ${projectId}`]);
  const demo = ctx.organisation.is_demo;
  const admin = ctx.role === "owner" || ctx.role === "admin";
  const canWrite = admin || ctx.role === "editor";
  const mine = (c: Connector) => rows.find((r) => r.provider === c.id);
  // Only ask a provider for its account list when there is a choice to make.
  const choices = new Map<string, Account[] | string>();
  if (admin) await Promise.all(rows.filter((r) => !r.account_id || q.change === r.provider).map(async (r) => choices.set(r.provider, await accountsOf(ctx, r.provider).catch((e) => messageOf(e)))));
  const tag = `<script async src="${appUrl("/t.js")}" data-key="${key}"${ctx.project.watch_agents ? ' data-agents="on"' : ""}></script>`;
  return (
    <>
      <PageHeader title="Settings" intro="Connect the tools you already use. We only read from them, except where you choose to send drafts or tasks. You can disconnect at any time." />
      <SettingsTabs projectId={projectId} current="integrations" />
      <Stack className="space-y-8">
        {q.problem && (
          <Notice tone="bad" title="Not connected">
            {q.problem.slice(0, 300)}
          </Notice>
        )}
        {q.connected && !q.problem && (
          <Notice tone="good" title="Connected">
            {q.pick
              ? "Choose which account to use below."
              : ["publish", "tasks"].includes(CONNECTORS.find((c) => c.id === q.connected)?.group ?? "")
                ? "It is ready to use."
                : "The first import has started. It brings in up to 13 months and can take a few minutes."}
          </Notice>
        )}
        {!admin && <Notice>Only an owner or admin can connect or disconnect tools.</Notice>}
        {GROUPS.map(([group, title]) => {
          const list = CONNECTORS.filter((c) => c.group === group);
          if (!list.length) return null;
          return (
            <section key={group} aria-labelledby={`g-${group}`}>
              <h2 id={`g-${group}`} className="mb-3 text-xl">
                {title}
              </h2>
              <Grid>
                {list.map((c) => {
                  const row = mine(c);
                  const accounts = choices.get(c.id);
                  const ready = oauthReady(c);
                  return (
                    <Card
                      key={c.id}
                      id={c.id}
                      title={c.name}
                      note={c.reads}
                      action={
                        (!row || demo) && comingSoon(c.id) ? (
                          <Badge>Coming soon</Badge>
                        ) : !row ? undefined : !row.account_id ? (
                          <Badge tone="warn">Choose an account</Badge>
                        ) : row.status === "error" ? (
                          <Badge tone="bad">Needs attention</Badge>
                        ) : (
                          <Badge tone="good">Connected</Badge>
                        )
                      }
                    >
                      {row ? (
                        <Stack>
                          {row.last_error && <Notice tone="bad">{row.last_error}</Notice>}
                          {row.account_id && (
                            <p className="text-muted">
                              {demo && comingSoon(c.id) ? "Shown here with made-up data. " : ""}
                              {row.account_name}
                              {c.sync ? ". " : " is ready to use."}
                              {c.sync ? (row.last_sync_at ? `Last imported ${ago(row.last_sync_at)}.` : "First import running.") : ""}
                            </p>
                          )}
                          {typeof accounts === "string" && <Notice tone="bad">{accounts}</Notice>}
                          {admin && Array.isArray(accounts) && (
                            <ActionForm action={pickAccount.bind(null, projectId, c.id)} className="flex flex-wrap items-end gap-2">
                              <Field label="Account" name="account">
                                <Select name="account" defaultValue={row.account_id ?? undefined} options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
                              </Field>
                              <Submit>Use this account</Submit>
                            </ActionForm>
                          )}
                          {admin && c.id === "hubspot" && row.account_id && (
                            <More summary="Read our website script's fields from HubSpot">
                              <ActionForm action={pickAccount.bind(null, projectId, c.id)} className="space-y-3">
                                <input type="hidden" name="account" value={row.account_id} />
                                <Grid>
                                  <Field label="Visit reference property" name="ref_property" hint="The internal name of the hidden field, such as alugence_ref">
                                    <Input name="ref_property" defaultValue={row.settings.ref_property} />
                                  </Field>
                                  <Field label="“How did you hear about us?” property" name="heard_property">
                                    <Input name="heard_property" defaultValue={row.settings.heard_property} />
                                  </Field>
                                </Grid>
                                <Submit small>Save</Submit>
                              </ActionForm>
                            </More>
                          )}
                          {admin && (
                            <div className="flex flex-wrap items-start gap-3">
                              {row.account_id && c.sync && (
                                <ActionForm action={syncNow.bind(null, projectId, c.id)}>
                                  <Submit variant="secondary" small>
                                    Import now
                                  </Submit>
                                </ActionForm>
                              )}
                              {row.status === "error" && ready && (
                                <a
                                  className="inline-flex min-h-8 items-center text-link underline"
                                  href={`/api/connect/${c.id}/start?project=${projectId}${c.id === "shopify" ? `&shop=${row.account_id}` : ""}`}
                                >
                                  Connect again
                                </a>
                              )}
                              <More summary="Disconnect">
                                <ActionForm action={removeConnection.bind(null, projectId, c.id)} className="space-y-3">
                                  <Check name="delete_data" label="Also delete everything imported from it" />
                                  <Submit variant="danger" small confirm={`Disconnect ${c.name}?`}>
                                    Disconnect
                                  </Submit>
                                </ActionForm>
                              </More>
                            </div>
                          )}
                        </Stack>
                      ) : comingSoon(c.id) ? (
                        <p className="text-muted">
                          We are testing this connection before we offer it.{["ga4", "gsc", "adobe", "google_ads"].includes(c.id) ? " You can upload a file below instead." : ""}
                        </p>
                      ) : !admin ? (
                        <p className="text-muted">Not connected.</p>
                      ) : c.fields ? (
                        <ActionForm action={connectKeys.bind(null, projectId, c.id)} className="space-y-3">
                          {c.fields
                            .filter((x) => c.id !== "shopify" || x.name === "shop")
                            .map((x) => (
                              <Field key={x.name} label={x.label} name={`${c.id}-${x.name}`} hint={x.hint}>
                                <Input name={x.name} id={`${c.id}-${x.name}`} type={x.secret ? "password" : "text"} autoComplete="off" required />
                              </Field>
                            ))}
                          {c.id === "shopify" && (
                            <More summary={ready ? "Use your own private app instead" : "Enter your own private app's details"}>
                              <Stack>
                                {c.fields
                                  .filter((x) => x.name !== "shop")
                                  .map((x) => (
                                    <Field key={x.name} label={x.label} name={`${c.id}-${x.name}`} hint={x.hint}>
                                      <Input name={x.name} id={`${c.id}-${x.name}`} type={x.secret ? "password" : "text"} autoComplete="off" />
                                    </Field>
                                  ))}
                              </Stack>
                            </More>
                          )}
                          <Submit small>Connect</Submit>
                        </ActionForm>
                      ) : ready ? (
                        <a
                          href={`/api/connect/${c.id}/start?project=${projectId}`}
                          className="inline-flex min-h-10 items-center rounded-control bg-action px-4 py-2 font-medium text-on-action no-underline hover:bg-action-hover"
                        >
                          Connect<span className="sr-only"> {c.name}</span>
                        </a>
                      ) : (
                        <p className="text-muted">Not available yet. We are waiting for approval from {c.name.split(" ")[0]}. You can upload a file below instead.</p>
                      )}
                    </Card>
                  );
                })}
              </Grid>
            </section>
          );
        })}
        {canWrite && (
          <section aria-labelledby="g-file">
            <h2 id="g-file" className="mb-3 text-xl">
              Upload a file
            </h2>
            <Card note="Use a CSV export from any tool. Uploading the same rows again updates them. Customer emails and IDs are turned into a one-way code before we save them.">
              <ActionForm action={uploadData.bind(null, projectId)} className="space-y-4">
                <Grid>
                  <Field label="What is in it?" name="kind">
                    <Select name="kind" options={Object.entries(IMPORTS).map(([value, v]) => ({ value, label: v.name }))} />
                  </Field>
                  <Field label="CSV file" name="file">
                    <Input name="file" type="file" accept=".csv,.tsv,.txt,text/csv" required />
                  </Field>
                </Grid>
                <Submit>Upload</Submit>
                <More summary="Which columns do you need?">
                  <ul className="space-y-2">
                    {Object.values(IMPORTS).map((v) => (
                      <li key={v.name}>
                        <strong>{v.name}:</strong> needs {v.needs.join(", ")}. Can also use {v.also.join(", ")}.
                      </li>
                    ))}
                  </ul>
                </More>
              </ActionForm>
            </Card>
          </section>
        )}
        <section aria-labelledby="g-script">
          <h2 id="g-script" className="mb-3 text-xl">
            Your website
          </h2>
          <Card note="A small script that spots visits from AI assistants, and can ask customers how they heard about you. It sets no cookies and keeps no IP address. It saves nothing in the browser unless your visitor agrees.">
            <Stack className="space-y-5">
              <Snippet label="1. Add this to every page" code={tag} />
              <Snippet label="2. Ask the question on your thank-you page" code={`<div data-alugence-question data-kind="order" data-record="ORDER NUMBER HERE"></div>`} />
              <Snippet label="3. Pass the visit into a form (optional)" code={`<form data-alugence> … </form>`} />
              <Snippet label="4. When a visitor agrees to analytics cookies (optional)" code={`<script>window.alugence && window.alugence.consent(true)</script>`} />
              <p className="text-muted">
                On WordPress and WooCommerce, install <TextLink href="/api/downloads/alugence-ai-visibility.zip">our plugin</TextLink>, which does all of this for you. On Shopify, use{" "}
                <TextLink href="/api/downloads/alugence.liquid">our theme snippet</TextLink>. <TextLink href="/docs/website-script">Read the full guide</TextLink>
              </p>
            </Stack>
          </Card>
        </section>
      </Stack>
    </>
  );
}
