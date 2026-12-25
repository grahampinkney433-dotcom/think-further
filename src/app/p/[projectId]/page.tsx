import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LineChart } from "@/components/chart";
import { link, RateStat, ScoreParts } from "@/components/data";
import { Refresh } from "@/components/form";
import { Badge, Card, Grid, More, Notice, PageHeader, Stack, Stat, Term, TextLink, Updated } from "@/components/ui";
import { ago, money, number, percent, plural } from "@/lib/format";
import { requireProject } from "@/services/auth";
import { hasPrompts } from "@/services/discovery";
import { annotations, lastDays, lastUpdated, progress, series, summary } from "@/services/measure";
import { whatChanged } from "@/services/news";
import { recommendations } from "@/services/recommend";
import { headline, overview } from "@/services/revenue";

export const metadata: Metadata = { title: "Home" };
export default async function Home({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  if (!(await hasPrompts(projectId)) && ctx.role !== "client" && ctx.role !== "viewer") redirect(`/p/${projectId}/setup`);
  const f = lastDays(28);
  const [s, lines, notes, at, p, q, m, jobs, news] = await Promise.all([
    summary(ctx, f),
    series(ctx, f),
    annotations(ctx, f),
    lastUpdated(ctx),
    progress(ctx),
    searchParams,
    overview(ctx, f),
    recommendations(ctx),
    whatChanged(ctx, f),
  ]);
  const h = headline(m);
  const base = `/p/${projectId}`;
  const running = p.total > 0 && p.done + p.failed < p.total;
  const own = s.own;
  const answers = (extra: Record<string, string> = {}) => link(`${base}/answers`, { from: f.from, to: f.to }, extra);
  const rivals = s.brands.filter((b) => b.brand.kind === "competitor");
  const ahead = own ? rivals.filter((r) => (r.now.mentionRate.value ?? 0) > (own.now.mentionRate.value ?? 0)) : [];
  return (
    <>
      <PageHeader title={ctx.project.name} intro={`${ctx.project.domain} · last 28 days`}>
        <Updated at={at && ago(at)} />
      </PageHeader>
      <Stack className="space-y-8">
        {running && (
          <Notice tone="beam" title={q.welcome ? "Your first checks are running" : "Today's checks are running"}>
            {p.done} of {plural(p.total, "answer")} in so far. The first results appear in a minute or two. The rest use a slower, cheaper queue and can take up to an hour.
            {!s.hasData && <Refresh seconds={5} />}
          </Notice>
        )}
        <section aria-labelledby="q1">
          <h2 id="q1" className="mb-3 text-2xl">
            Are we visible?
          </h2>
          {own && s.hasData ? (
            <Stack>
              <p className="max-w-2xl text-lg">
                AI assistants named {own.brand.name} in {percent(own.now.mentionRate.value)} of the {own.now.validAnswers} answers we checked.
                {rivals.length > 0 &&
                  (ahead.length ? ` ${ahead[0].brand.name} was named more often, in ${percent(ahead[0].now.mentionRate.value)}.` : " None of your competitors was named more often.")}
              </p>
              <Grid cols={4}>
                <Stat hero label={<Term k="alugence_score">Alugence Score</Term>} value={own.now.score ?? "No data"} evidence="Observed" detail="Out of 100" href={answers()} />
                <RateStat term="mention_rate" label="Mention rate" now={own.now.mentionRate} before={own.previous?.mentionRate} href={answers({ mentioned: own.brand.id })} />
                <RateStat term="citation_rate" label="Citation rate" now={own.now.citationRate} before={own.previous?.citationRate} href={answers({ cited: "1" })} />
                <RateStat
                  term="recommendation_rate"
                  label="Recommendation rate"
                  now={own.now.recommendationRate}
                  before={own.previous?.recommendationRate}
                  href={answers({ mentioned: own.brand.id })}
                />
              </Grid>
              <Card
                title="Mention rate over time"
                note="Each point covers the seven days up to it. The shaded band is the 95% range for your brand."
                action={<TextLink href={`${base}/visibility`}>See all measures</TextLink>}
              >
                <LineChart title="Mention rate over time" series={lines.slice(0, 5)} notes={notes.map((n) => ({ day: n.day, text: n.text }))} />
              </Card>
              <More summary="How the score is made up">
                <ScoreParts m={own.now} />
              </More>
            </Stack>
          ) : (
            <Notice title={running ? "Waiting for the first answers" : "No answers yet"}>
              {running ? (
                "This page refreshes by itself."
              ) : (
                <>
                  Add a few prompts to start. <TextLink href={`${base}/prompts`}>Go to prompts</TextLink>
                </>
              )}
            </Notice>
          )}
        </section>
        <section aria-labelledby="q2">
          <h2 id="q2" className="mb-3 text-2xl">
            Is it making money?
          </h2>
          {h || m.leads.total.n > 0 || m.site || m.google ? (
            <Stack>
              <Grid cols={4}>
                {h && <Stat hero label="AI revenue" value={money(h.observed, h.currency)} evidence="Observed" detail={`${percent(h.share, 1)} of all revenue`} />}
                {m.orders.total.n > 0 && (
                  <Stat
                    label="Customers who said AI"
                    value={money(m.orders.declared.value, m.currency)}
                    evidence="Declared"
                    detail={`${m.orders.both.n} of ${plural(m.orders.declared.n, "order")} also counted as observed`}
                  />
                )}
                {m.leads.total.n > 0 && (
                  <Stat label="AI leads" value={number(m.leads.observed.n)} evidence="Observed" detail={`${percent(m.leads.observed.n / m.leads.total.n, 1)} of ${number(m.leads.total.n)} leads`} />
                )}
                {m.site && <Stat label="Visits from AI" value={number(m.site.ai.sessions)} evidence="Observed" />}
                {m.google && <Stat label="Clicks from Google's AI answers" value={number(m.google.clicks)} evidence="Observed" />}
              </Grid>
              <p className="text-muted">
                Observed is the least AI brought you, because some AI apps hide where visitors came from. <TextLink href={`${base}/revenue`}>See where it comes from</TextLink>
              </p>
            </Stack>
          ) : (
            <Notice title="Not connected yet">
              Link your shop, your CRM or Google Analytics to see orders and leads from AI. <TextLink href={`${base}/settings/integrations`}>Connect a tool</TextLink>
            </Notice>
          )}
        </section>
        <section aria-labelledby="q3">
          <h2 id="q3" className="mb-3 text-2xl">
            What changed?
          </h2>
          <Card>
            {news.length ? (
              <ul className="divide-y divide-line">
                {news.map((n) => (
                  <li key={n.text} className="flex flex-wrap items-baseline justify-between gap-3 py-2.5">
                    <span>
                      <Badge tone={n.tone}>{n.label}</Badge> <span className="ml-1">{n.text}</span>
                    </span>
                    <TextLink href={n.href} className="text-sm">
                      {n.go}
                    </TextLink>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">Nothing moved more than normal variation in the last 28 days.</p>
            )}
          </Card>
        </section>
        <section aria-labelledby="q4">
          <h2 id="q4" className="mb-3 text-2xl">
            What do we do next?
          </h2>
          {jobs.length ? (
            <Card action={<TextLink href={`${base}/actions`}>See all {jobs.length} jobs</TextLink>} title="Start with these">
              <ol className="divide-y divide-line">
                {jobs.slice(0, 3).map((j, i) => (
                  <li key={j.id} className="py-3">
                    <p className="font-medium">
                      {i + 1}. {j.link ? <TextLink href={j.link}>{j.title}</TextLink> : j.title}
                    </p>
                    <p className="mt-1 text-muted">{j.why}</p>
                  </li>
                ))}
              </ol>
            </Card>
          ) : (
            <Notice title="Nothing to do yet">
              Jobs appear after a few days of answers. You can <TextLink href={`${base}/site`}>check your website</TextLink> now.
            </Notice>
          )}
        </section>
      </Stack>
    </>
  );
}
