import type { Metadata } from "next";
import { addNote, removeNote } from "@/app/actions/project";
import { BarList, LineChart } from "@/components/chart";
import { FailureNote, Filters, link, queryOf, RateCell, RateStat, ScoreParts, Sentiment } from "@/components/data";
import { ActionForm, AutoSelect, Submit } from "@/components/form";
import { Card, cx, EmptyState, Field, Grid, Input, More, Notice, PageHeader, Stack, Stat, Table, Tabs, Td, Term, TextLink, Updated } from "@/components/ui";
import { SavedViews } from "@/components/views";
import { engineName, location } from "@/lib/config";
import { ago, isoDay, number, percent, shortDate } from "@/lib/format";
import { difference } from "@/lib/metrics";
import { requireProject } from "@/services/auth";
import { annotations, beforeLabel, breakdown, facets, filterFrom, lastUpdated, METRIC_LABELS, type Metric, series, summary } from "@/services/measure";

import { BesideSearch, Industry } from "./beside";
import { Perception } from "./perception";

export const metadata: Metadata = { title: "Visibility" };
export default async function Visibility({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const q = await searchParams;
  const f = filterFrom(q);
  const view = ["compare", "topics", "perception", "search", "industry"].includes(q.view) ? q.view : "";
  const metric = (Object.keys(METRIC_LABELS).includes(q.metric) ? q.metric : "mentionRate") as Metric;
  const base = `/p/${projectId}`,
    here = `${base}/visibility`;
  const [s, fc, at] = await Promise.all([summary(ctx, f), facets(ctx), lastUpdated(ctx)]);
  const own = s.own;
  const answers = (extra: Record<string, string>) => link(`${base}/answers`, queryOf(f), { from: f.from, to: f.to }, extra);
  const tabs = (
    <Tabs
      label="Visibility views"
      current={view}
      items={[
        ["", "Overview"],
        ["compare", "Head to head"],
        ["topics", "Topics and countries"],
        ["perception", "How AI describes you"],
        ["search", "Next to search"],
        ["industry", "Your industry"],
      ].map(([key, label]) => ({ key, label, href: link(here, queryOf(f), { view: key }) }))}
    />
  );
  const top = (
    <>
      <PageHeader title="Visibility" intro="How often AI assistants name, link to and recommend you, next to your competitors.">
        <Updated at={at && ago(at)} />
      </PageHeader>
      {tabs}
      <Filters
        filter={f}
        engines={ctx.project.engines}
        facets={fc}
        keep={{ view, metric: q.metric, rival: q.rival }}
        extra={!view && <AutoSelect name="metric" label="Chart" value={metric} options={Object.entries(METRIC_LABELS).map(([value, label]) => ({ value, label }))} />}
      />
      <SavedViews ctx={ctx} page="visibility" query={q} />
    </>
  );
  if (view === "search" || view === "industry")
    return (
      <>
        <PageHeader title="Visibility" intro="How often AI assistants name, link to and recommend you, next to your competitors." />
        {tabs}
        {view === "search" ? <BesideSearch ctx={ctx} f={f} /> : <Industry ctx={ctx} />}
      </>
    );
  if (!own || !s.hasData)
    return (
      <>
        {top}
        <EmptyState title="No answers for this choice">Try a longer date range or fewer filters. New prompts take up to an hour to fill in.</EmptyState>
      </>
    );
  const rivals = s.brands.filter((b) => b.brand.kind === "competitor");

  if (view === "compare") {
    const rival = rivals.find((r) => r.brand.id === q.rival) ?? rivals[0];
    if (!rival)
      return (
        <>
          {top}
          <EmptyState title="No competitor has been named yet">
            <TextLink href={`${base}/settings/brands`}>Add competitors</TextLink>
          </EmptyState>
        </>
      );
    const [byEngine, byTopic, line] = await Promise.all([breakdown(ctx, f, "engine"), breakdown(ctx, f, "topic"), series(ctx, f, "mentionRate", [rival.brand.id])]);
    const d = difference(own.now.mentionRate, rival.now.mentionRate) ?? { value: 0, low: -1, high: 1 };
    const certain = d.low > 0 || d.high < 0;
    type M = typeof rival.now;
    const rows: [string, "mention_rate" | "citation_rate" | "share_of_voice" | "recommendation_rate", (m: M) => M["mentionRate"]][] = [
      ["Mention rate", "mention_rate", (m) => m.mentionRate],
      ["Citation rate", "citation_rate", (m) => m.citationRate],
      ["Share of voice", "share_of_voice", (m) => m.shareOfVoice],
      ["Recommendation rate", "recommendation_rate", (m) => m.recommendationRate],
    ];
    return (
      <>
        {top}
        <Stack>
          <form method="get" className="flex flex-wrap gap-2">
            {Object.entries({ ...queryOf(f), view }).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
            <AutoSelect name="rival" label="Compare with" value={rival.brand.id} options={rivals.map((r) => ({ value: r.brand.id, label: r.brand.name }))} />
          </form>
          <Notice tone={certain ? (d.value > 0 ? "good" : "bad") : "neutral"} title={certain ? `${d.value > 0 ? own.brand.name : rival.brand.name} is ahead` : "Too close to call"}>
            {`The gap in mention rate is ${Math.abs(Math.round(d.value * 100))} points. The true gap is likely between ${Math.round(d.low * 100)} and ${Math.round(d.high * 100)}.`}
          </Notice>
          <Card title={`${own.brand.name} and ${rival.brand.name}`}>
            <Table caption="Head to head" head={["Measure", own.brand.name, rival.brand.name]}>
              {rows.map(([label, k, get]) => (
                <tr key={label}>
                  <Td>
                    <Term k={k}>{label}</Term>
                  </Td>
                  <Td>
                    <RateCell r={get(own.now)} bold />
                  </Td>
                  <Td>
                    <RateCell r={get(rival.now)} />
                  </Td>
                </tr>
              ))}
              <tr>
                <Td>
                  <Term k="average_position">Average position</Term>
                </Td>
                <Td className="font-semibold">{own.now.averagePosition ? number(own.now.averagePosition) : "No data"}</Td>
                <Td>{rival.now.averagePosition ? number(rival.now.averagePosition) : "No data"}</Td>
              </tr>
              <tr>
                <Td>
                  <Term k="sentiment">Sentiment</Term>
                </Td>
                <Td>
                  <Sentiment value={own.now.sentiment} />
                </Td>
                <Td>
                  <Sentiment value={rival.now.sentiment} />
                </Td>
              </tr>
              <tr>
                <Td>
                  <Term k="alugence_score">Alugence Score</Term>
                </Td>
                <Td className="font-semibold">{own.now.score ?? "No data"}</Td>
                <Td>{rival.now.score ?? "No data"}</Td>
              </tr>
            </Table>
          </Card>
          <Card title="Mention rate over time">
            <LineChart title="Mention rate, head to head" series={line} />
          </Card>
          <Grid>
            {(
              [
                ["By engine", byEngine, engineName],
                ["By topic", byTopic, String],
              ] as const
            ).map(([title, list, name]) => (
              <Card key={title} title={title}>
                <Table caption={title} head={["", own.brand.name, rival.brand.name]}>
                  {list.map((b) => (
                    <tr key={b.key}>
                      <Td>{name(b.key)}</Td>
                      <Td>
                        <RateCell r={b.own.mentionRate} bold />
                      </Td>
                      <Td>
                        <RateCell r={b.all.get(rival.brand.id)?.mentionRate} />
                      </Td>
                    </tr>
                  ))}
                </Table>
              </Card>
            ))}
          </Grid>
          <p>
            <TextLink href={link(`${base}/sources`, queryOf(f), { view: "gaps", rival: rival.brand.id })}>See the prompts where {rival.brand.name} is named and you are not</TextLink>
          </p>
        </Stack>
      </>
    );
  }
  if (view === "perception") {
    return (
      <>
        {top}
        <Perception ctx={ctx} f={f} />
      </>
    );
  }
  if (view === "topics") {
    const [topics, countries] = await Promise.all([breakdown(ctx, f, "topic"), breakdown(ctx, f, "country")]);
    return (
      <>
        {top}
        <Stack>
          {(
            [
              ["By topic", topics, String, "topic"],
              ["By country", countries, (c: string) => location(c).name, "country"],
            ] as const
          ).map(([title, list, name, key]) => (
            <Card key={title} title={title}>
              <Table caption={title} head={["", "Mention rate", "Citation rate", "Recommendation rate", "Strongest competitor", ""]}>
                {[...list]
                  .sort((a, b) => (b.own.mentionRate.value ?? 0) - (a.own.mentionRate.value ?? 0))
                  .map((b) => (
                    <tr key={b.key}>
                      <Td className="font-medium">{name(b.key)}</Td>
                      <Td>
                        <RateCell r={b.own.mentionRate} bold />
                      </Td>
                      <Td>
                        <RateCell r={b.own.citationRate} />
                      </Td>
                      <Td>
                        <RateCell r={b.own.recommendationRate} />
                      </Td>
                      <Td>{b.leader ? `${b.leader.brand.name} ${percent(b.leader.metrics.mentionRate.value)}` : "None named"}</Td>
                      <Td>
                        <TextLink href={answers({ [key]: b.key })}>Answers</TextLink>
                      </Td>
                    </tr>
                  ))}
              </Table>
            </Card>
          ))}
        </Stack>
      </>
    );
  }
  const [lines, engines, notes] = await Promise.all([series(ctx, f, metric), breakdown(ctx, f, "engine"), annotations(ctx, f)]);
  const editable = ["owner", "admin", "editor"].includes(ctx.role);
  return (
    <>
      {top}
      <Stack className="space-y-6">
        <Grid cols={4}>
          <Stat
            hero
            label={<Term k="alugence_score">Alugence Score</Term>}
            value={own.now.score ?? "No data"}
            evidence="Observed"
            detail={own.previous?.score != null ? `Was ${own.previous.score}, ${beforeLabel(f)}` : "Out of 100"}
            href={answers({})}
          />
          <RateStat term="mention_rate" label="Mention rate" now={own.now.mentionRate} before={own.previous?.mentionRate} href={answers({ mentioned: own.brand.id })} since={beforeLabel(f)} />
          <RateStat term="citation_rate" label="Citation rate" now={own.now.citationRate} before={own.previous?.citationRate} href={answers({ cited: "1" })} since={beforeLabel(f)} />
          <RateStat
            term="recommendation_rate"
            label="Recommendation rate"
            now={own.now.recommendationRate}
            before={own.previous?.recommendationRate}
            href={answers({ mentioned: own.brand.id })}
            since={beforeLabel(f)}
          />
          <RateStat term="share_of_voice" label="Share of voice" now={own.now.shareOfVoice} before={own.previous?.shareOfVoice} href={answers({ mentioned: own.brand.id })} since={beforeLabel(f)} />
          <Stat label={<Term k="weighted_share">Weighted share of voice</Term>} value={percent(own.now.weightedShare)} evidence="Observed" detail="Being named earlier counts for more" />
          <Stat
            label={<Term k="average_position">Average position</Term>}
            value={own.now.averagePosition ? number(own.now.averagePosition) : "No data"}
            evidence="Observed"
            detail="1 is named first"
          />
          <Stat
            label={<Term k="sentiment">Sentiment</Term>}
            value={own.now.sentiment === null ? "No data" : `${own.now.sentiment > 0 ? "+" : ""}${own.now.sentiment.toFixed(2)}`}
            evidence="Observed"
            detail={`From ${own.now.sentimentN} answers, on a scale of -1 to 1`}
            href={answers({ mentioned: own.brand.id })}
          />
        </Grid>
        <Card title={`${METRIC_LABELS[metric]} over time`} note="Each point covers the seven days up to it, because one day is too few answers to trust.">
          <LineChart
            title={`${METRIC_LABELS[metric]} over time`}
            series={lines.slice(0, 5)}
            format={metric === "score" ? "score" : metric === "sentiment" || metric === "averagePosition" ? "number" : "percent"}
            notes={notes.map((n) => ({ day: n.day, text: n.text }))}
          />
          {lines.length > 5 && <p className="mt-2 text-sm text-muted">Showing five brands. The table below has them all.</p>}
        </Card>
        <Card title="You and your competitors" action={<TextLink href={link(here, queryOf(f), { view: "compare" })}>Compare head to head</TextLink>}>
          <Table caption="All tracked brands" head={["Brand", "Mention rate", "Share of voice", "Citation rate", "Recommended", "Position", "Sentiment", "Score"]}>
            {[...s.brands, ...s.subBrands].map(({ brand, now }) => (
              <tr key={brand.id} className={cx(brand.kind === "own" && "bg-beam-soft")}>
                <Td className="font-medium">
                  {brand.name}
                  {brand.kind !== "own" && brand.kind !== "competitor" && (
                    <span className="block text-sm font-normal text-muted">{brand.kind === "sub_brand" ? "Sub-brand" : "Product line"}, not counted in share of voice</span>
                  )}
                </Td>
                <Td>
                  <RateCell r={now.mentionRate} bold={brand.kind === "own"} />
                </Td>
                <Td>{brand.kind === "own" || brand.kind === "competitor" ? percent(now.shareOfVoice.value) : "Not counted"}</Td>
                <Td>{percent(now.citationRate.value)}</Td>
                <Td>{percent(now.recommendationRate.value)}</Td>
                <Td>{now.averagePosition ? number(now.averagePosition) : "None"}</Td>
                <Td>
                  <Sentiment value={now.sentiment} />
                </Td>
                <Td className="font-semibold">{now.score ?? "None"}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Grid>
          <Card title="By engine" note="How often each assistant names you.">
            <BarList
              title="Mention rate by engine"
              rows={engines.map((e) => ({
                label: engineName(e.key),
                value: e.own.mentionRate.value,
                own: true,
                low: e.own.mentionRate.low ?? undefined,
                high: e.own.mentionRate.high ?? undefined,
                detail: `of ${number(e.own.mentionRate.n)} answers`,
              }))}
            />
          </Card>
          <Card title="What makes up your score" action={<TextLink href={`${base}/settings#weights`}>Change the weights</TextLink>}>
            <ScoreParts m={own.now} />
          </Card>
        </Grid>
        {editable && (
          <More summary="Notes on the chart">
            <ActionForm action={addNote.bind(null, projectId)} resetOnOk className="flex flex-wrap items-end gap-3">
              <Field label="Date" name="day">
                <Input name="day" type="date" required defaultValue={isoDay()} max={isoDay()} />
              </Field>
              <Field label="Note" name="text">
                <Input name="text" required maxLength={120} placeholder="New pricing page" />
              </Field>
              <Submit variant="secondary">Add note</Submit>
            </ActionForm>
            <ul className="mt-3 space-y-1">
              {notes.map((n) => (
                <li key={n.id} className="flex items-center gap-3">
                  {shortDate(n.day)}: {n.text}
                  {n.kind === "note" && (
                    <ActionForm action={removeNote.bind(null, projectId, n.id)}>
                      <Submit small variant="secondary">
                        Remove
                      </Submit>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          </More>
        )}
        <FailureNote m={own.now} />
      </Stack>
    </>
  );
}
