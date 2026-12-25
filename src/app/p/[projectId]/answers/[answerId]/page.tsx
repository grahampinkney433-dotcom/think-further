import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Diff, Highlighted } from "@/components/answer-text";
import { Sentiment } from "@/components/data";
import { AutoSelect } from "@/components/form";
import { Badge, buttonClass, Card, Grid, Notice, PageHeader, Stack, Table, Td, Term, TextLink } from "@/components/ui";
import { engine, engineName, location } from "@/lib/config";
import { date, money, shortDate } from "@/lib/format";
import { getAnswer } from "@/services/answers";
import { requireProject } from "@/services/auth";

export const metadata: Metadata = { title: "Answer" };
const TYPES: Record<string, string> = {
  owned: "Yours",
  competitor: "Competitor",
  editorial: "Article",
  review: "Review site",
  forum: "Forum",
  video: "Video",
  reference: "Reference",
  marketplace: "Shop",
  other: "Other",
};
export default async function Answer({ params, searchParams }: { params: Promise<{ projectId: string; answerId: string }>; searchParams: Promise<{ compare?: string }> }) {
  const { projectId, answerId } = await params;
  const { ctx } = await requireProject(projectId);
  const q = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(answerId)) notFound();
  const a = await getAnswer(ctx, answerId, q.compare);
  if (!a) notFound();
  const base = `/p/${projectId}`;
  const own = a.mentions.find((m) => m.kind === "own");
  const e = engine(a.answer.engine);
  return (
    <>
      <PageHeader
        eyebrow={`${e.name}, ${date(a.answer.day)}`}
        title={a.prompt.text}
        intro={`Asked in ${location(a.answer.country).name}${a.prompt.city ? `, ${a.prompt.city.split(",")[0]}` : ""}. Collected through the ${e.surface === "API" ? "provider's API, so it can differ from the app" : "public interface"}.${a.raw.model ? ` Model: ${a.raw.model}.` : ""}`}
      >
        <a className={buttonClass("secondary")} href={`/api/answers/${answerId}/image?project=${projectId}`} download>
          Download as image
        </a>
      </PageHeader>
      <Stack className="space-y-6">
        {!a.answer.has_answer && <Notice title="No AI answer appeared">Google showed ordinary results for this search on this day. That is a finding, not an error.</Notice>}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card title="What it said" note="Your brand is in solid underline, competitors in dotted underline.">
            <Highlighted text={a.found.text} mentions={a.found.mentions} brands={a.brands} />
          </Card>
          <Stack>
            <Card title="Your brand">
              {own ? (
                <dl className="space-y-2">
                  <div>
                    <dt className="text-sm text-muted">Position</dt>
                    <dd>
                      Named {own.position === 1 ? "first" : `in position ${own.position}`}, {own.occurrences} time{own.occurrences > 1 ? "s" : ""}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted">Tone</dt>
                    <dd>
                      <Sentiment value={a.answer.sentiment === null ? null : Number(a.answer.sentiment)} />
                      {a.answer.sentiment_quote && <q className="mt-1 block text-muted">{a.answer.sentiment_quote}</q>}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted">Recommended</dt>
                    <dd>
                      {a.answer.recommended === null ? "Not analysed" : a.answer.recommended ? "Yes" : "No, only named"}
                      {a.answer.recommendation_quote && <q className="mt-1 block text-muted">{a.answer.recommendation_quote}</q>}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted">Linked to your site</dt>
                    <dd>{a.answer.own_cited ? "Yes" : "No"}</dd>
                  </div>
                </dl>
              ) : (
                <p>Not named in this answer.</p>
              )}
              {a.answer.judge_error && <p className="mt-2 text-sm text-muted">We could not analyse the tone of this answer.</p>}
            </Card>
            <Card title="Brands named">
              <ol className="list-inside list-decimal space-y-1">
                {a.mentions.map((m) => (
                  <li key={m.id}>
                    {m.name}
                    {m.kind !== "competitor" && " "}
                    {m.kind !== "competitor" && <Badge tone="beam">Yours</Badge>}
                  </li>
                ))}
              </ol>
              {!a.mentions.length && <p className="text-muted">None that you track.</p>}
            </Card>
            {a.claims.length > 0 && (
              <Card title="Claims about you">
                <ul className="space-y-2">
                  {a.claims.map((c) => (
                    <li key={c.id}>
                      {c.subject}: {c.claim}{" "}
                      <Badge tone={c.verdict === "wrong" ? "bad" : c.verdict === "match" ? "good" : "neutral"}>
                        {{ wrong: "Wrong", match: "Correct", unverifiable: "Not on your fact sheet", unchecked: "Not checked" }[c.verdict as string]}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </Stack>
        </div>
        <Card title="Sources it linked to">
          {a.citations.length ? (
            <Table caption="Sources" head={["", "Page", "Type"]}>
              {a.citations.map((c) => (
                <tr key={c.id}>
                  <Td>{c.position}</Td>
                  <Td>
                    <a href={c.url} target="_blank" rel="noopener noreferrer nofollow" className="text-link underline">
                      {c.title || c.url}
                    </a>
                    <span className="block text-sm text-muted">{c.host}</span>
                  </Td>
                  <Td>
                    <Badge tone={c.source_type === "owned" ? "beam" : "neutral"}>{TYPES[c.source_type]}</Badge>
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="text-muted">It did not link to any sources.</p>
          )}
        </Card>
        {(a.raw.products?.length > 0 || a.raw.ads?.length > 0 || a.raw.places?.length > 0 || a.raw.fanout?.length > 0) && (
          <Grid>
            {a.raw.products?.length > 0 && (
              <Card title="Products shown">
                <ul className="space-y-1">
                  {a.raw.products.map((p: any, i: number) => (
                    <li key={i}>
                      {p.title}{" "}
                      <span className="text-muted">
                        {p.price ? money(p.price, p.currency || "GBP") : ""}
                        {p.merchant ? ` from ${p.merchant}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {a.raw.ads?.length > 0 && (
              <Card title="Ads shown">
                <ul className="space-y-1">
                  {a.raw.ads.map((p: any, i: number) => (
                    <li key={i}>
                      {p.title} <span className="text-muted">{p.advertiser}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {a.raw.places?.length > 0 && (
              <Card title="Places shown">
                <ul className="space-y-1">
                  {a.raw.places.map((p: any, i: number) => (
                    <li key={i}>
                      {p.title}{" "}
                      <span className="text-muted">
                        {p.address}
                        {p.rating ? `, rated ${p.rating}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {a.raw.fanout?.length > 0 && (
              <Card title={<Term k="fan_out">Searches it ran</Term>}>
                <ul className="space-y-1">
                  {a.raw.fanout.map((x: string) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </Card>
            )}
          </Grid>
        )}
        <Card
          title="What changed"
          note={a.previous ? `Compared with ${date(a.previous.day)}. Green was added, red was removed.` : "This is the first answer we have for this prompt and engine."}
          action={
            a.history.length > 1 && (
              <form method="get">
                <AutoSelect
                  name="compare"
                  label="Compare with"
                  value={a.previous?.id ?? ""}
                  options={a.history.filter((h) => h.id !== answerId).map((h) => ({ value: h.id, label: shortDate(h.day) }))}
                />
              </form>
            )
          }
        >
          {a.previous && <Diff parts={a.previous.diff} />}
        </Card>
        {a.history.length > 1 && (
          <Card title="History">
            <Table caption="Earlier answers" head={["Date", "You", "Tone", ""]}>
              {a.history.slice(0, 15).map((h) => (
                <tr key={h.id}>
                  <Td>{date(h.day)}</Td>
                  <Td>{h.own_mentioned ? `Named, position ${h.own_position}` : "Not named"}</Td>
                  <Td>{h.own_mentioned ? <Sentiment value={h.sentiment === null ? null : Number(h.sentiment)} /> : ""}</Td>
                  <Td>{h.id === answerId ? "This one" : <TextLink href={`${base}/answers/${h.id}`}>Read</TextLink>}</Td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
        <p>
          <TextLink href={`${base}/prompts/${a.prompt.id}`}>Back to the prompt</TextLink> <span className="text-muted">for {engineName(a.answer.engine)} and the rest</span>
        </p>
      </Stack>
    </>
  );
}
