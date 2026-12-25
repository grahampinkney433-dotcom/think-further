import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { recheck, savePrompt } from "@/app/actions/project";
import { LineChart } from "@/components/chart";
import { Filters, link, queryOf, RateCell, RateStat, Sentiment } from "@/components/data";
import { ActionForm, Refresh, Submit } from "@/components/form";
import { Badge, Card, Check, EmptyState, Field, Grid, Input, Meter, More, Notice, PageHeader, Select, Stack, Stat, Table, Td, Term, TextLink } from "@/components/ui";
import { creditCost, engineName, LANGUAGE_NAMES, LIVE_ENGINES, location } from "@/lib/config";
import { ago, date, number, plural, shortDate } from "@/lib/format";
import { listAnswers } from "@/services/answers";
import { requireProject } from "@/services/auth";
import { read } from "@/services/context";
import { breakdown, filterFrom, promptTable, series } from "@/services/measure";
import { engineList, FUNNELS, INTENTS } from "@/services/prompts";

export const metadata: Metadata = { title: "Prompt" };
export default async function Prompt({ params, searchParams }: { params: Promise<{ projectId: string; promptId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId, promptId } = await params;
  const { ctx } = await requireProject(projectId);
  const q = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(promptId)) notFound();
  const [found] = await read(ctx, (tx) => tx`select status from prompts where id = ${promptId} and project_id = ${projectId}`);
  if (!found) notFound();
  const f = { ...filterFrom(q), prompt: promptId };
  const [[p], engines, lines, answers, fan, waiting, personas] = await Promise.all([
    promptTable(ctx, f, { status: found.status }),
    breakdown(ctx, f, "engine"),
    series(ctx, f),
    listAnswers(ctx, { prompt: promptId, engine: f.engine, limit: 40 }),
    read(
      ctx,
      (tx) =>
        tx`select query, count(*)::int as n, array_agg(distinct engine) as engines from fanout_queries where prompt_id = ${promptId} and seen_on between ${f.from} and ${f.to} group by 1 order by 2 desc limit 20`,
    ),
    read(
      ctx,
      (tx) =>
        tx`select engine, status, error, slot, created_at from runs where prompt_id = ${promptId} and created_at > now() - interval '3 days' and status <> 'done' order by created_at desc limit 10`,
    ),
    read(ctx, (tx) => tx`select id, name from personas where project_id = ${projectId}`),
  ]);
  if (!p) notFound();
  const m = p.metrics,
    o = p.opportunity;
  const base = `/p/${projectId}`;
  const edit = ["owner", "admin", "editor"].includes(ctx.role);
  const open = waiting.filter((r) => ["queued", "submitted", "skipped"].includes(r.status) && r.slot !== "scheduled");
  return (
    <>
      <PageHeader
        eyebrow="Prompt"
        title={p.text}
        intro={`${p.city ? `${p.city.split(",")[0]}, ` : ""}${location(p.country).name}, in ${LANGUAGE_NAMES[p.language] ?? p.language}. Checked ${p.frequency}. ${p.engines ? engineList(p.engines) : ""}`}
      />
      <Filters filter={f} engines={p.engines ?? ctx.project.engines} />
      <Stack className="space-y-6">
        {open.length > 0 && (
          <Notice tone="beam" title="Checking now">
            {plural(open.length, "answer")} on the way: {open.map((r) => engineName(r.engine)).join(", ")}.<Refresh seconds={5} />
          </Notice>
        )}
        {m ? (
          <>
            <Grid cols={4}>
              <RateStat hero term="mention_rate" label="Mention rate" now={m.mentionRate} href={link(`${base}/answers`, queryOf(f), { prompt: promptId })} />
              <RateStat term="citation_rate" label="Citation rate" now={m.citationRate} />
              <RateStat term="recommendation_rate" label="Recommendation rate" now={m.recommendationRate} />
              <Stat
                label={<Term k="opportunity_score">Priority</Term>}
                value={o.score}
                evidence="Estimated"
                detail={o.assumed.length ? `We assumed a middle value for ${o.assumed.join(" and ")}` : "Out of 100"}
              />
            </Grid>
            <Grid>
              <Card title="Mention rate over time">
                <LineChart title="Mention rate over time" series={lines.slice(0, 5)} height={220} />
              </Card>
              <Card title="What the priority is made of" note="All four are multiplied together.">
                <dl className="space-y-3">
                  {(
                    [
                      ["Demand", o.parts.demand],
                      ["Commercial value", o.parts.value],
                      ["Room to improve", o.parts.gap],
                      ["Ease of winning", o.parts.ease],
                    ] as const
                  ).map(([l, v]) => (
                    <div key={l}>
                      <dt className="flex justify-between">
                        <span>{l}</span>
                        <span className="font-medium">{Math.round(v * 100)}</span>
                      </dt>
                      <dd className="mt-1">
                        <Meter value={v} label={l} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </Card>
            </Grid>
            <Card title="By engine">
              <Table caption="Results by engine" head={["Engine", "Mention rate", "Citation rate", "Position", "Sentiment", "Strongest competitor"]}>
                {engines.map((e) => (
                  <tr key={e.key}>
                    <Td className="font-medium">{engineName(e.key)}</Td>
                    <Td>
                      <RateCell r={e.own.mentionRate} bold />
                    </Td>
                    <Td>
                      <RateCell r={e.own.citationRate} />
                    </Td>
                    <Td>{e.own.averagePosition ? number(e.own.averagePosition) : "None"}</Td>
                    <Td>
                      <Sentiment value={e.own.sentiment} />
                    </Td>
                    <Td>
                      {e.leader ? (
                        <>
                          {e.leader.brand.name} <RateCell r={e.leader.metrics.mentionRate} />
                        </>
                      ) : (
                        "None named"
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          </>
        ) : (
          <EmptyState title="No answers in these dates">New prompts take up to an hour. You can also check now.</EmptyState>
        )}
        <Card title="Answers" note="Open one to read it in full and see what changed since last time.">
          {answers.length ? (
            <Table caption="Recent answers" head={["Date", "Engine", "You", "Brands named", "Links", ""]}>
              {answers.map((a) => (
                <tr key={a.id}>
                  <Td className="whitespace-nowrap">
                    {shortDate(a.day)}
                    {a.slot !== "scheduled" && a.slot && <span className="block text-sm text-muted">Checked on demand</span>}
                  </Td>
                  <Td>{engineName(a.engine)}</Td>
                  <Td>{!a.has_answer ? <Badge>No AI answer</Badge> : a.own_mentioned ? <Badge tone="good">Named, position {a.own_position}</Badge> : <Badge tone="warn">Not named</Badge>}</Td>
                  <Td>{(a.brands ?? []).join(", ") || "None"}</Td>
                  <Td>
                    {a.citation_count}
                    {a.own_cited && " (yours too)"}
                  </Td>
                  <Td>
                    <TextLink href={`${base}/answers/${a.id}`}>Read</TextLink>
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="text-muted">None yet.</p>
          )}
        </Card>
        {edit && (
          <Grid>
            <Card title="Check now" note="On-demand checks use action credits and stay out of your averages, so they cannot skew them.">
              <ActionForm action={recheck.bind(null, projectId, promptId)} className="space-y-3">
                <div>
                  {LIVE_ENGINES.map((e) => (
                    <Check
                      key={e.id}
                      name="engines"
                      value={e.id}
                      defaultChecked={e.core && ctx.project.engines.includes(e.id)}
                      label={
                        <>
                          {e.name} <span className="text-muted">{plural(creditCost(e.creditAction as "recheck_core"), "credit")}</span>
                        </>
                      }
                    />
                  ))}
                </div>
                <Submit>Check now</Submit>
              </ActionForm>
            </Card>
            <Card title="Settings">
              <ActionForm action={savePrompt.bind(null, projectId, promptId)} className="space-y-4">
                <Grid>
                  <Field label="Topic" name="topic">
                    <Input name="topic" defaultValue={p.topic ?? ""} />
                  </Field>
                  <Field label="Category" name="category">
                    <Input name="category" defaultValue={p.category ?? ""} />
                  </Field>
                  <Field label="What they want" name="intent">
                    <Select
                      name="intent"
                      defaultValue={p.intent}
                      options={INTENTS.map((v) => ({ value: v, label: { informational: "To learn", commercial: "To compare", transactional: "To buy", navigational: "To find a site" }[v] as string }))}
                    />
                  </Field>
                  <Field label="Stage" name="funnel">
                    <Select name="funnel" defaultValue={p.funnel} options={FUNNELS.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} />
                  </Field>
                  <Field label="How often" name="frequency">
                    <Select
                      name="frequency"
                      defaultValue={p.frequency}
                      options={[
                        { value: "daily", label: "Daily" },
                        { value: "weekly", label: "Weekly" },
                      ]}
                    />
                  </Field>
                  <Field label="Value to you, 0 to 100" name="value" hint="Used for priority.">
                    <Input name="value" inputMode="numeric" defaultValue={p.commercial_value === null ? "" : Math.round(p.commercial_value * 100)} />
                  </Field>
                  {personas.length > 0 && (
                    <Field label="Asked by" name="persona">
                      <Select name="persona" defaultValue={p.persona_id ?? ""} options={[{ value: "", label: "Anyone" }, ...personas.map((x) => ({ value: x.id, label: x.name }))]} />
                    </Field>
                  )}
                </Grid>
                <Check name="branded" label="Contains your brand name" defaultChecked={p.branded} />
                <More summary="Engines for this prompt">
                  {LIVE_ENGINES.map((e) => (
                    <Check key={e.id} name="engines" id={`own-${e.id}`} value={e.id} label={e.name} defaultChecked={p.engines?.includes(e.id)} />
                  ))}
                  <p className="text-sm text-muted">None ticked means the project's engines.</p>
                </More>
                <Submit variant="secondary">Save</Submit>
              </ActionForm>
            </Card>
          </Grid>
        )}
        {fan.length > 0 && (
          <Card title={<Term k="fan_out">Searches the assistants ran</Term>}>
            <ul className="space-y-1">
              {fan.map((x) => (
                <li key={x.query}>
                  {x.query}{" "}
                  <span className="text-sm text-muted">
                    {x.n} times, {x.engines.map(engineName).join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {waiting.some((r) => r.status === "failed") && (
          <p className="text-sm text-muted">
            Some recent checks failed and are left out of the numbers:{" "}
            {waiting
              .filter((r) => r.status === "failed")
              .map((r) => `${engineName(r.engine)} ${ago(r.created_at)}`)
              .join(", ")}
            .
          </p>
        )}
        <p className="text-sm text-muted">Added {date(p.created_at)}.</p>
      </Stack>
    </>
  );
}
