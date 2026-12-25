import type { Metadata } from "next";
import { BarList } from "@/components/chart";
import { Filters, link, queryOf, RateCell } from "@/components/data";
import { AutoSelect } from "@/components/form";
import { Badge, Card, EmptyState, Grid, PageHeader, Stack, Table, Tabs, Td, Term, TextLink } from "@/components/ui";
import { engineName } from "@/lib/config";
import { SOURCE_TYPES } from "@/lib/extract";
import { percent } from "@/lib/format";
import { requireProject } from "@/services/auth";
import { brands, facets, filterFrom } from "@/services/measure";
import { citationGap, mentionGap, sourceTable, sourceTypes } from "@/services/sources";

export const metadata: Metadata = { title: "Sources" };
const TYPE_NAMES: Record<string, string> = {
  owned: "Your site",
  competitor: "Competitor",
  editorial: "Articles",
  review: "Review sites",
  forum: "Forums",
  video: "Video",
  reference: "Reference",
  marketplace: "Shops",
  other: "Other",
};
export default async function Sources({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const q = await searchParams;
  const f = filterFrom(q);
  const view = q.view === "gaps" ? "gaps" : "";
  const level = (["host", "url"].includes(q.level) ? q.level : "domain") as "domain" | "host" | "url";
  const base = `/p/${projectId}`,
    here = `${base}/sources`;
  const fc = await facets(ctx);
  const type = (SOURCE_TYPES as string[]).includes(q.type) ? q.type : undefined;
  const head = (extra?: React.ReactNode) => (
    <>
      <PageHeader title="Sources" intro="The websites AI assistants read and link to when they answer your prompts." />
      <Tabs
        label="Source views"
        current={view}
        items={[
          ["", "Who gets linked to"],
          ["gaps", "Gaps to close"],
        ].map(([key, label]) => ({ key, label, href: link(here, queryOf(f), { view: key }) }))}
      />
      <Filters filter={f} engines={ctx.project.engines} facets={fc} keep={{ view, level: q.level, type: q.type, rival: q.rival }} extra={extra} />
    </>
  );
  if (view === "gaps") {
    const [cites, names, list] = await Promise.all([citationGap(ctx, f), mentionGap(ctx, f, q.rival), brands(ctx)]);
    return (
      <>
        {head(
          <AutoSelect
            name="rival"
            label="Competitor"
            value={q.rival ?? ""}
            options={[{ value: "", label: "Any" }, ...list.filter((b) => b.kind === "competitor").map((b) => ({ value: b.id, label: b.name }))]}
          />,
        )}
        <Stack className="space-y-6">
          <Card title="Prompts where a competitor is named more often than you">
            {names.length ? (
              <Table caption="Mention gaps" head={["Prompt", "You", "Competitor", ""]}>
                {names.slice(0, 50).map((g) => (
                  <tr key={g.id}>
                    <Td>
                      <TextLink href={`${base}/prompts/${g.id}`}>{g.text}</TextLink>
                      {g.topic && <span className="block text-sm text-muted">{g.topic}</span>}
                    </Td>
                    <Td>
                      <RateCell r={g.own} bold />
                    </Td>
                    <Td>
                      {g.rival?.name} <RateCell r={g.theirs} />
                    </Td>
                    <Td>
                      <TextLink href={link(`${base}/answers`, queryOf(f), { prompt: g.id, notMentioned: list[0]?.id })}>Answers without you</TextLink>
                    </Td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="text-muted">None in these dates.</p>
            )}
          </Card>
          <Card title="Websites that help competitors but not you" note="These pages were linked to in answers that name a competitor and leave you out. Being covered there is a good next step.">
            {cites.length ? (
              <Table caption="Citation gaps" head={["Website", "Type", "Answers", "Prompts", "Competitors named", ""]}>
                {cites.map((c) => (
                  <tr key={c.domain}>
                    <Td>
                      <span className="font-medium">{c.domain}</span>
                      <a href={c.url} target="_blank" rel="noopener noreferrer nofollow" className="block text-sm text-link underline">
                        {c.title || "Most linked page"}
                      </a>
                    </Td>
                    <Td>
                      <Badge>{TYPE_NAMES[c.type]}</Badge>
                    </Td>
                    <Td>{c.answers}</Td>
                    <Td>{c.prompts}</Td>
                    <Td>{c.rivals.join(", ")}</Td>
                    <Td>
                      <TextLink href={link(`${base}/answers`, queryOf(f), { domain: c.domain })}>Answers</TextLink>
                    </Td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="text-muted">None in these dates.</p>
            )}
          </Card>
        </Stack>
      </>
    );
  }
  const [t, types] = await Promise.all([sourceTable(ctx, { ...f, type }, level, 100, q.q), sourceTypes(ctx, f)]);
  return (
    <>
      {head(
        <>
          <AutoSelect
            name="level"
            label="Group by"
            value={level}
            options={[
              { value: "domain", label: "Website" },
              { value: "host", label: "Subdomain" },
              { value: "url", label: "Page" },
            ]}
          />
          <AutoSelect name="type" label="Type" value={type ?? ""} options={[{ value: "", label: "All types" }, ...SOURCE_TYPES.map((v) => ({ value: v, label: TYPE_NAMES[v] }))]} />
          <input name="q" type="search" defaultValue={q.q} aria-label="Search sources" placeholder="Search" className="field w-36 py-1" />
        </>,
      )}
      {t.rows.length ? (
        <Stack className="space-y-6">
          <Grid>
            <Card title="What kind of website">
              <BarList title="Links by type of website" rows={types.map((x) => ({ label: TYPE_NAMES[x.type], value: x.share, own: x.type === "owned", detail: `${x.n} links` }))} />
            </Card>
            <Card title="Your share of links" note={`${t.total} links in ${t.answers} answers.`}>
              <p className="font-display text-5xl font-semibold text-beam">{percent(types.find((x) => x.type === "owned")?.share ?? 0)}</p>
              <p className="mt-2 text-muted">of all links go to your websites. Competitors' own sites get {percent(types.find((x) => x.type === "competitor")?.share ?? 0)}.</p>
            </Card>
          </Grid>
          <Card title={level === "domain" ? "Websites" : level === "host" ? "Subdomains" : "Pages"}>
            <Table
              caption="Sources"
              head={[
                "Source",
                "Type",
                <Term key="s" k="citation_share">
                  Citation share
                </Term>,
                "Links",
                "Prompts",
                "Also name you",
                "Engines",
                "",
              ]}
            >
              {t.rows.map((r) => (
                <tr key={r.key}>
                  <Td className="max-w-md break-words font-medium">
                    {level === "url" ? (
                      <a href={r.key} target="_blank" rel="noopener noreferrer nofollow" className="text-link underline">
                        {r.title || r.key}
                      </a>
                    ) : (
                      r.key
                    )}
                    {level === "url" && <span className="block text-sm font-normal text-muted">{r.key}</span>}
                  </Td>
                  <Td>
                    <Badge tone={r.type === "owned" ? "beam" : "neutral"}>{r.type === "competitor" && r.brand ? r.brand : TYPE_NAMES[r.type]}</Badge>
                  </Td>
                  <Td>{percent(r.share, 1)}</Td>
                  <Td>{r.citations}</Td>
                  <Td>{r.prompts}</Td>
                  <Td>{percent(r.withOwn)}</Td>
                  <Td className="text-sm">{r.engines.map(engineName).join(", ")}</Td>
                  <Td>
                    <TextLink href={link(`${base}/answers`, queryOf(f), level === "url" ? { url: r.key } : { domain: r.key })}>Answers</TextLink>
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        </Stack>
      ) : (
        <EmptyState title="No links found">Try a longer date range or a different type.</EmptyState>
      )}
    </>
  );
}
