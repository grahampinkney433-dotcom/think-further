import type { Metadata } from "next";
import { addLogs, checkAccess, checkPageNow, crawlNow, issue, makeCode, removeLogs, uploadLogFile } from "@/app/actions/act";
import { setAgentWatch } from "@/app/actions/research";
import { LineChart } from "@/components/chart";
import { CodeMaker } from "@/components/code-maker";
import { link } from "@/components/data";
import { ActionForm, AutoSelect, Copy, Refresh, Submit } from "@/components/form";
import { Badge, Card, EmptyState, EvidenceTag, Field, Grid, Input, More, Notice, PageHeader, Select, Stack, Stat, Table, Tabs, Td, Textarea, TextLink, type Tone } from "@/components/ui";
import { engineName } from "@/lib/config";
import { appUrl } from "@/lib/env";
import { ago, dateTime, number, percent, plural, shortDate } from "@/lib/format";
import { AREAS } from "@/lib/page-checks";
import { requireProject } from "@/services/auth";
import { botReport, LOG_SOURCES, logSources } from "@/services/bots";
import { AGENT_SIGNS, agentVisits } from "@/services/collect";
import type { Ctx } from "@/services/context";
import { filterFrom } from "@/services/measure";
import { usage } from "@/services/quota";
import { type Access, auditHistory, auditWithPages, crawlSize, issueGroups, latestAudit } from "@/services/site";
import { Edge } from "./edge";

export const metadata: Metadata = { title: "Site" };
export const maxDuration = 300;
const VIEWS = [
  ["", "Problems"],
  ["pages", "Pages"],
  ["access", "Who can get in"],
  ["bots", "AI crawler visits"],
  ["code", "Code for your site"],
  ["edge", "Pages for AI crawlers"],
] as const;
type Props = { ctx: Ctx; can: boolean; base: string; q: Record<string, string> };
export default async function Site({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const [{ ctx }, q] = await Promise.all([requireProject(projectId), searchParams]);
  const view = VIEWS.some(([k]) => k === q.view) ? q.view : "";
  const p: Props = { ctx, q, base: `/p/${projectId}`, can: ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only" };
  return (
    <>
      <PageHeader title="Site" intro="Can AI assistants reach your website, read it and quote it?" />
      <Tabs label="Site views" current={view} items={VIEWS.map(([key, label]) => ({ key, label, href: link(`${p.base}/site`, { view: key }) }))} />
      {view === "pages" ? (
        <Pages {...p} />
      ) : view === "access" ? (
        <AccessView {...p} />
      ) : view === "bots" ? (
        <Bots {...p} />
      ) : view === "code" ? (
        <Code {...p} />
      ) : view === "edge" ? (
        <Edge {...p} />
      ) : (
        <Problems {...p} />
      )}
    </>
  );
}
const TONE: Record<string, Tone> = { high: "bad", medium: "warn", low: "neutral" };
const WORD: Record<string, string> = { high: "Serious", medium: "Moderate", low: "Minor" };

async function Problems({ ctx, can, base, q }: Props) {
  const status = q.show === "fixed" || q.show === "ignored" ? q.show : "open";
  const [now, last, groups, history, u] = await Promise.all([latestAudit(ctx, "site", false), latestAudit(ctx, "site"), issueGroups(ctx, status), auditHistory(ctx), usage(ctx)]);
  const running = now && ["queued", "running"].includes(now.status);
  const left = Math.max(0, u.auditsLimit - u.auditsUsed);
  return (
    <Stack className="space-y-6">
      {running && (
        <Notice tone="beam" title="Reading your site">
          We read {now.page_limit} pages at most, a few at a time. This page refreshes by itself.
          <Refresh seconds={8} />
        </Notice>
      )}
      {now?.status === "failed" && (
        <Notice tone="bad" title="The last check did not finish">
          {now.error}
        </Notice>
      )}
      {last ? (
        <Grid cols={4}>
          <Stat hero label="Site score" value={last.score} evidence="Observed" detail={`Average of ${plural(last.summary.pages, "page")}, out of 100`} />
          <Stat
            label="Open problems"
            value={number(groups.length && status === "open" ? groups.reduce((s, g) => s + g.pages, 0) : (last.summary.issues ?? 0))}
            evidence="Observed"
            detail={`Of ${plural(groups.length, "kind")}. Last checked ${ago(last.finished_at)}`}
          />
          <Stat label="Pages we found" value={number(last.summary.found)} evidence="Observed" detail={`${number(last.summary.inSitemap)} listed in your sitemap`} />
          <Stat label="Page checks left" value={number(left)} detail={`Of ${number(u.auditsLimit)} this month. We check ${crawlSize(ctx)} pages a week for you.`} />
        </Grid>
      ) : (
        !running && (
          <EmptyState title="We have not read your site yet">
            We open each page the way an AI crawler does, without running JavaScript, and look for anything that stops it being read or quoted.
          </EmptyState>
        )
      )}
      {can && (
        <Grid>
          <Card title="Check the whole site" note="It runs every week by itself. You can also run it now.">
            <ActionForm action={crawlNow.bind(null, ctx.projectId)} className="flex flex-wrap items-end gap-3">
              <Field label="How many pages?" name="pages">
                <Input name="pages" type="number" min={1} max={Math.min(250, left)} defaultValue={Math.min(crawlSize(ctx), left)} className="w-28" />
              </Field>
              <Submit variant={last ? "secondary" : "primary"}>Check my site</Submit>
            </ActionForm>
          </Card>
          <Card title="Check one page" note="Yours or anyone's. Uses one page check.">
            <ActionForm action={checkPageNow.bind(null, ctx.projectId)} className="flex flex-wrap items-end gap-3">
              <Field label="Page address" name="url" className="min-w-0 flex-1">
                <Input name="url" required placeholder={`https://${ctx.project.domain}/`} />
              </Field>
              <Submit variant="secondary" pending="Reading the page…">
                Check page
              </Submit>
            </ActionForm>
          </Card>
        </Grid>
      )}
      {history.length > 1 && (
        <Card title="Site score over time">
          <LineChart
            title="Site score"
            format="score"
            series={[{ name: "Site score", own: true, points: [...history].reverse().map((h) => ({ day: new Date(h.finished_at).toISOString().slice(0, 10), value: h.score })) }] as never}
          />
        </Card>
      )}
      {(last || groups.length > 0) && (
        <section aria-labelledby="problems">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="problems" className="text-xl">
              {{ open: "What to fix", fixed: "Fixed", ignored: "Ignored" }[status]}
            </h2>
            <p className="flex gap-4 text-sm">
              {[
                ["", "Open"],
                ["fixed", "Fixed"],
                ["ignored", "Ignored"],
              ].map(([k, label]) => (
                <TextLink
                  key={k}
                  href={link(`${base}/site`, { show: k })}
                  aria-current={status === (k || "open") ? "page" : undefined}
                  className={status === (k || "open") ? "font-semibold no-underline" : ""}
                >
                  {label}
                </TextLink>
              ))}
            </p>
          </div>
          <Stack>
            {!groups.length && <p className="text-muted">{status === "open" ? "Nothing to fix. We will tell you if that changes." : "Nothing here yet."}</p>}
            {groups.map((g) => (
              <Card
                key={g.check_id}
                id={`i-${g.check_id}`}
                title={g.message}
                note={AREAS[g.area as "access"]}
                action={status === "fixed" ? <Badge tone="good">Fixed</Badge> : <Badge tone={TONE[g.severity]}>{WORD[g.severity]}</Badge>}
              >
                {status !== "fixed" && (
                  <p>
                    <strong>How to fix it:</strong> {g.fix}
                  </p>
                )}
                <More summary={`${plural(g.pages, "page")}: ${g.items[0].found}`}>
                  <ul className="divide-y divide-line">
                    {g.items.slice(0, 50).map((i) => (
                      <li key={i.id} className="flex flex-wrap items-start justify-between gap-3 py-2">
                        <span className="min-w-0 flex-1">
                          <a href={i.url} rel="noopener noreferrer" className="break-all text-link underline">
                            {i.url}
                          </a>
                          <span className="block text-sm text-muted">
                            {i.found}
                            {i.fixed_at && ` Fixed ${ago(i.fixed_at)}, and we checked it.`}
                          </span>
                        </span>
                        {can && status !== "fixed" && (
                          <ActionForm action={issue.bind(null, ctx.projectId)}>
                            <input type="hidden" name="id" value={i.id} />
                            <input type="hidden" name="title" value={`${g.message}: ${i.url.replace(/^https?:\/\//, "").slice(0, 120)}`} />
                            <input type="hidden" name="detail" value={`${i.url}\n${i.found}\n\n${g.fix}`} />
                            <div className="flex flex-wrap gap-1">
                              {status === "open" && (
                                <>
                                  <Submit small variant="secondary" name="do" value="check" pending="Reading…">
                                    Check my fix
                                  </Submit>
                                  <Submit small variant="quiet" name="do" value="task">
                                    Add to tasks
                                  </Submit>
                                </>
                              )}
                              <Submit small variant="quiet" name="do" value={status === "ignored" ? "open" : "ignore"}>
                                {status === "ignored" ? "Stop ignoring" : "Ignore"}
                              </Submit>
                            </div>
                          </ActionForm>
                        )}
                      </li>
                    ))}
                  </ul>
                </More>
              </Card>
            ))}
          </Stack>
        </section>
      )}
    </Stack>
  );
}

async function Pages({ ctx, base }: Props) {
  const last = await latestAudit(ctx, "site");
  const got = last && (await auditWithPages(ctx, last.id));
  if (!got) return <EmptyState title="No pages yet" action={<TextLink href={`${base}/site`}>Check your site</TextLink>} />;
  return (
    <Card title="Pages we read" note={`${dateTime(got.audit.finished_at)}. Lowest scores first.`}>
      <Table caption="Pages and their scores" head={["Page", "Score", "Words AI can read", "To fix"]}>
        {got.pages.map((p) => {
          const bad = p.checks.filter((c: { result: string }) => c.result !== "pass").length;
          return (
            <tr key={p.id}>
              <Td className="max-w-xl">
                <TextLink href={link(`${base}/site/${got.audit.id}`, { page: String(p.id) })}>{p.title || p.url}</TextLink>
                <span className="block break-all text-sm text-muted">{p.url}</span>
              </Td>
              <Td>
                <Badge tone={p.score >= 80 ? "good" : p.score >= 50 ? "warn" : "bad"}>{p.score}</Badge>
              </Td>
              <Td>{number(p.words)}</Td>
              <Td>{bad || "Nothing"}</Td>
            </tr>
          );
        })}
      </Table>
    </Card>
  );
}

const RESULT: Record<Access["result"], [Tone, string]> = {
  open: ["good", "Can get in"],
  robots: ["bad", "Kept out by robots.txt"],
  blocked: ["bad", "Turned away"],
  challenged: ["bad", "Asked to prove it is human"],
  unknown: ["neutral", "No reply"],
};
const PURPOSE: Record<string, [string, string]> = {
  search: ["Finds pages for AI answers", "Let these in. Without them, assistants cannot link to you."],
  user: ["Opens a page when a person asks", "Let these in. Each visit is a real person asking about you. Some of them may ignore robots.txt."],
  training: ["Collects text to train models", "Your choice. Keeping these out does not stop you being linked to."],
  other: ["Other", ""],
};
async function AccessView({ ctx, can }: Props) {
  const a = await latestAudit(ctx, "access");
  const rows = (a?.summary?.rows ?? []) as Access[];
  return (
    <Stack className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-muted">
          We read your robots.txt, then ask for your home page under each crawler's name to see if a firewall turns it away. A firewall that checks addresses may treat the real crawler differently, so
          look at your crawler visits as well.
        </p>
        {can && (
          <ActionForm action={checkAccess.bind(null, ctx.projectId)}>
            <Submit pending="Checking…">{a ? "Check again" : "Check now"}</Submit>
          </ActionForm>
        )}
      </div>
      {!a && <EmptyState title="Not checked yet">It takes under a minute.</EmptyState>}
      {a && (
        <>
          <p className="text-sm text-muted">
            Checked {ago(a.finished_at)}. {a.summary.robotsFound ? "Your robots.txt was read." : "You have no robots.txt, so every crawler is allowed."}
          </p>
          {a.summary.robotsStatus >= 500 && <Notice tone="bad">Your robots.txt answers with an error. Google stops reading a site when that happens.</Notice>}
          {Object.entries(PURPOSE).map(([key, [title, note]]) => {
            const list = rows.filter((r) => r.purpose === key);
            return list.length ? (
              <Card key={key} title={title} note={note}>
                <Table caption={title} head={["Crawler", "Run by", "Result", "Why"]}>
                  {list.map((r) => (
                    <tr key={r.bot}>
                      <Td className="font-medium">{r.bot}</Td>
                      <Td>{r.operator}</Td>
                      <Td>
                        <Badge tone={key === "training" && r.result === "robots" ? "neutral" : RESULT[r.result][0]}>{RESULT[r.result][1]}</Badge>
                      </Td>
                      <Td className="text-sm text-muted">
                        {r.robotsOnly ? `A robots.txt setting, not a crawler. ${r.rule ?? "No rule."}` : r.result === "robots" ? r.rule : r.status ? `Your site answered with code ${r.status}` : ""}
                      </Td>
                    </tr>
                  ))}
                </Table>
              </Card>
            ) : null;
          })}
        </>
      )}
    </Stack>
  );
}

const HOW: Record<string, string> = {
  cloudflare: "Logpush, HTTP requests, to an HTTP destination. Add header_Authorization to the address, or use the address with your key.",
  cloudfront: "Real-time logs to Amazon Data Firehose, with an HTTP endpoint. Put your key in the access key box. Or upload the standard log files.",
  fastly: "Logging, HTTPS endpoint, JSON format. Include the time, client IP, URL, status, user agent and referrer.",
  akamai: "DataStream 2 to a custom HTTPS endpoint, JSON format, with your key as a custom header.",
  gcp: "A log sink to Pub/Sub, with a push subscription to the address with your key.",
  vercel: "Log Drains, JSON format, with your key as a custom header.",
  netlify: "Log Drains, General HTTP endpoint, traffic logs, with your key as the authorization header.",
  wordpress: "Install our WordPress plugin and paste the key in its settings.",
  webhook: "Send JSON or web server log lines with a time, user agent, address, path and status.",
};
async function Bots({ ctx, can, q }: Props) {
  const f = filterFrom(q);
  const [r, sources] = await Promise.all([botReport(ctx, f), logSources(ctx)]);
  const admin = can && ["owner", "admin"].includes(ctx.role);
  const visits = await agentVisits(ctx, f);
  const total = r.bots.reduce((s, b) => s + b.verified + b.unverifiable, 0),
    fake = r.bots.reduce((s, b) => s + b.spoofed, 0);
  const days = [...new Set(r.days.map((d) => d.day))];
  const lines = Object.entries({ search: "Search for answers", user: "Opened for a person", training: "Training" }).map(([k, name], i) => ({
    name,
    own: i === 0,
    brandId: k,
    points: days.map((day) => ({ day, value: r.days.find((d) => d.day === day && d.purpose === k)?.hits ?? 0 })),
  }));
  return (
    <Stack className="space-y-6">
      {total > 0 || fake > 0 ? (
        <>
          <form method="get" className="mb-5">
            <input type="hidden" name="view" value="bots" />
            <AutoSelect name="range" label="Dates" value={f.range} options={["7", "28", "90"].map((v) => ({ value: v, label: `Last ${v} days` }))} />
          </form>
          <Grid cols={4}>
            <Stat hero label="AI crawler visits" value={number(total)} evidence="Observed" detail={`${percent(r.bots.reduce((s, b) => s + b.verified, 0) / Math.max(1, total))} proven by address`} />
            <Stat
              label="Opened for a person"
              value={number(r.days.filter((d) => d.purpose === "user").reduce((s, d) => s + d.hits, 0))}
              evidence="Observed"
              detail="Someone asked an assistant about a page of yours"
            />
            <Stat label="Pretenders" value={number(fake)} evidence="Observed" detail="Used a crawler's name from the wrong address. Not counted." />
            {r.visits.length > 0 && (
              <Stat label="Visits sent by AI" value={number(r.visits.reduce((s, v) => s + v.n, 0))} evidence="Observed" detail="People who came from an assistant, from your logs" />
            )}
          </Grid>
          {days.length > 1 && (
            <Card title="Visits each day">
              <LineChart title="AI crawler visits each day" format="number" series={lines as never} />
            </Card>
          )}
          <Card title="Which crawlers">
            <Table caption="AI crawlers that visited" head={["Crawler", "Run by", "Visits", "Proven", "Pretenders", "Errors", "Pages", "Last seen"]}>
              {r.bots.map((b) => (
                <tr key={b.bot}>
                  <Td className="font-medium">{b.bot}</Td>
                  <Td>{b.operator}</Td>
                  <Td>{number(b.verified + b.unverifiable)}</Td>
                  <Td>{b.verified ? number(b.verified) : b.unverifiable ? "Cannot be checked" : "0"}</Td>
                  <Td>{number(b.spoofed)}</Td>
                  <Td>{number(b.errors)}</Td>
                  <Td>{number(b.pages)}</Td>
                  <Td className="whitespace-nowrap text-sm text-muted">{ago(b.last)}</Td>
                </tr>
              ))}
            </Table>
          </Card>
          <Grid>
            <Card title="Pages they read most" note="Next to how often AI linked to each page in the same dates.">
              <Table caption="Pages read by AI crawlers" head={["Page", "Visits", "Errors", "Links from AI"]}>
                {r.pages.slice(0, 20).map((p) => (
                  <tr key={p.path}>
                    <Td className="break-all">{p.path}</Td>
                    <Td>{number(p.hits)}</Td>
                    <Td>{p.errors || "–"}</Td>
                    <Td>{p.cited || "–"}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Stack>
              {r.visits.length > 0 && (
                <Card title="Where AI sent people">
                  <Table caption="Pages visitors from AI landed on" head={["Page", "From", "Visits"]}>
                    {r.visits.slice(0, 10).map((v) => (
                      <tr key={v.page + v.engine}>
                        <Td className="break-all">{v.page}</Td>
                        <Td>{engineName(v.engine)}</Td>
                        <Td>{number(v.n)}</Td>
                      </tr>
                    ))}
                  </Table>
                </Card>
              )}
              {r.neverRead.length > 0 && (
                <Card title="Linked to, but not read lately" note="AI linked to these pages, but no search crawler read them in these dates. Its copy may be old.">
                  <ul className="space-y-1">
                    {r.neverRead.slice(0, 8).map((n) => (
                      <li key={n.url} className="break-all text-sm">
                        {n.url} <span className="text-muted">({plural(n.citations, "link")})</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </Stack>
          </Grid>
        </>
      ) : (
        <EmptyState title={sources.length ? "Waiting for the first visits" : "Connect your logs"}>
          {sources.length
            ? "Visits appear here a few minutes after your service sends its first batch."
            : "Google Analytics cannot see AI crawlers. Your server or CDN logs can. We keep hourly counts for each crawler and page, and never store a visitor's address."}
        </EmptyState>
      )}
      <Card
        title="AI agents using a browser"
        note="Some assistants now browse like a person, so their name is not in your logs. Our website script can count visits that behave like software: clicks with no mouse movement, or whole phrases typed at once."
        action={<EvidenceTag kind="Estimated" />}
      >
        {ctx.project.watch_agents ? (
          visits.total ? (
            <Grid>
              <div>
                <p className="mb-2 font-semibold">{plural(visits.total, "visit")} that behaved like an agent</p>
                <Table caption="Pages visited by likely agents" head={["Page", "Visits"]}>
                  {visits.pages.map((p) => (
                    <tr key={p.page}>
                      <Td className="break-all">{p.page}</Td>
                      <Td>{number(p.visits)}</Td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div>
                <p className="mb-2 font-semibold">What gave them away</p>
                <ul className="space-y-1">
                  {visits.signs.map((s) => (
                    <li key={s.sign}>
                      {AGENT_SIGNS[s.sign]}: {number(s.visits)}
                    </li>
                  ))}
                </ul>
              </div>
            </Grid>
          ) : (
            <p className="text-muted">
              None seen in these dates. Check that the script on your site has data-agents="on" in it. <TextLink href={`/p/${ctx.projectId}/settings/integrations`}>Get the script</TextLink>
            </p>
          )
        ) : (
          <p>This is off. Mouse and typing behaviour is personal to some visitors, so you choose whether to use it.</p>
        )}
        <p className="mt-3 text-sm text-muted">
          We keep only a count for each page and day. We do not record who it was, what they typed or where they came from. People who use assistive software can look the same, so treat this as a
          guide and never block anyone because of it.
        </p>
        {admin && (
          <ActionForm action={setAgentWatch.bind(null, ctx.projectId)} className="mt-3">
            <Submit small variant="secondary" name="do" value={ctx.project.watch_agents ? "off" : "on"}>
              {ctx.project.watch_agents ? "Switch off" : "Switch on"}
            </Submit>
          </ActionForm>
        )}
      </Card>
      <Card title="Your logs" note="Send logs from your CDN, your host or WordPress, or upload a file.">
        <Stack className="space-y-5">
          {sources.length > 0 && (
            <ul className="divide-y divide-line">
              {sources.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span>
                    {s.name} <span className="text-sm text-muted">{s.last_received_at ? `last batch ${ago(s.last_received_at)}` : `added ${shortDate(s.created_at)}, nothing received yet`}</span>
                  </span>
                  {admin && (
                    <ActionForm action={removeLogs.bind(null, ctx.projectId, s.id)}>
                      <Submit small variant="quiet" confirm="Remove this? Its key stops working at once.">
                        Remove
                      </Submit>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          )}
          {admin && (
            <ActionForm action={addLogs.bind(null, ctx.projectId)} className="space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Where are your logs?" name="kind">
                  <Select
                    name="kind"
                    options={Object.entries(LOG_SOURCES)
                      .filter(([k]) => k !== "file")
                      .map(([value, label]) => ({ value, label }))}
                  />
                </Field>
                <Submit>Make a log key</Submit>
              </div>
            </ActionForm>
          )}
          <div>
            <p className="mb-1 font-medium">Send them here</p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-control bg-sunk p-2 text-sm">{appUrl("/api/logs")}</code>
              <Copy text={appUrl("/api/logs")} />
            </div>
            <p className="mt-1 text-sm text-muted">Put the key in a header, as “Authorization: Bearer YOUR KEY”. If your service cannot send headers, add ?key=YOUR KEY to the address.</p>
          </div>
          <More summary="Where to find this in each service">
            <dl className="space-y-2">
              {Object.entries(HOW).map(([k, how]) => (
                <div key={k}>
                  <dt className="font-medium">{LOG_SOURCES[k as "gcp"]}</dt>
                  <dd className="text-muted">{how}</dd>
                </div>
              ))}
            </dl>
          </More>
          {can && (
            <ActionForm action={uploadLogFile.bind(null, ctx.projectId)} className="flex flex-wrap items-end gap-3 border-t border-line pt-5">
              <Field label="Or upload a log file" name="file" hint="Up to 9.5 MB. It can be a .gz file.">
                <Input name="file" type="file" accept=".log,.txt,.json,.ndjson,.gz,.csv,.tsv" required />
              </Field>
              <Submit variant="secondary" pending="Reading…">
                Upload
              </Submit>
            </ActionForm>
          )}
        </Stack>
      </Card>
    </Stack>
  );
}

function Code({ ctx, can }: Props) {
  if (!can) return <EmptyState title="View only">Ask an editor to make code for your site.</EmptyState>;
  return (
    <Stack className="space-y-6">
      <Card title="Structured data for a page" note="Labels that tell machines what a page is about. We only use what a visitor can already see on the page, and list anything missing.">
        <CodeMaker action={makeCode.bind(null, ctx.projectId)}>
          <input type="hidden" name="what" value="schema" />
          <Field label="Page address" name="url">
            <Input name="url" required placeholder={`https://${ctx.project.domain}/`} />
          </Field>
          <Submit pending="Reading the page…">Make the code</Submit>
        </CodeMaker>
      </Card>
      <Card title="llms.txt" note="A plain list of your main pages, made for AI tools.">
        <Stack>
          <Notice title="Be realistic about this one">
            No major AI assistant has said it uses llms.txt to choose what to name or link to, and there is no proof that it raises visibility. Google says it does not use it for its AI answers. It
            takes a minute and does no harm, but fix your problems list first.
          </Notice>
          <CodeMaker action={makeCode.bind(null, ctx.projectId)}>
            <input type="hidden" name="what" value="llms" />
            <Field label="What you do, in one or two sentences" name="summary" hint="Leave empty to use your home page's description.">
              <Textarea name="summary" rows={2} maxLength={400} />
            </Field>
            <Submit>Make the file</Submit>
          </CodeMaker>
        </Stack>
      </Card>
      <p className="text-sm text-muted">
        <EvidenceTag kind="Observed" /> Everything here comes from your own pages and your fact sheet.
      </p>
    </Stack>
  );
}
