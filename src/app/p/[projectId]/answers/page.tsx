import type { Metadata } from "next";
import { Filters, link, type Query, queryOf, Sentiment } from "@/components/data";
import { Badge, Card, EmptyState, PageHeader, Stack, Table, Td, TextLink } from "@/components/ui";
import { SavedViews } from "@/components/views";
import { engineName } from "@/lib/config";
import { shortDate } from "@/lib/format";
import { listAnswers } from "@/services/answers";
import { requireProject } from "@/services/auth";
import { brands, facets, filterFrom } from "@/services/measure";

export const metadata: Metadata = { title: "Answers" };
const UUID = /^[0-9a-f-]{36}$/;
export default async function Answers({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const q = await searchParams;
  const f = filterFrom(q);
  const id = (v?: string) => (v && UUID.test(v) ? v : undefined);
  const extra: Query = { mentioned: id(q.mentioned), notMentioned: id(q.notMentioned), cited: q.cited, domain: q.domain, url: q.url, prompt: id(q.prompt), feature: q.feature };
  const page = Math.max(1, Number(q.page) || 1);
  const [rows, list, fc] = await Promise.all([listAnswers(ctx, { ...f, ...(extra as object), limit: 51, offset: (page - 1) * 50 }), brands(ctx), facets(ctx)]);
  const name = (b?: string | null) => list.find((x) => x.id === b)?.name ?? "that brand";
  const what = [
    extra.mentioned && `that name ${name(extra.mentioned)}`,
    extra.notMentioned && `that do not name ${name(extra.notMentioned)}`,
    extra.cited && "that link to your website",
    extra.domain && `that link to ${extra.domain}`,
    extra.url && `that link to ${extra.url}`,
    extra.prompt && "to one prompt",
  ]
    .filter(Boolean)
    .join(" and ");
  const here = `/p/${projectId}/answers`;
  return (
    <>
      <PageHeader title="Answers" intro={what ? `Answers ${what}. These are the evidence behind the number you clicked.` : "Every answer we collected, newest first."} />
      <Filters
        filter={f}
        engines={ctx.project.engines}
        facets={fc}
        keep={extra}
        extra={
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted">Containing</span>
            <select name="feature" defaultValue={q.feature ?? ""} className="field w-auto py-1">
              <option value="">Anything</option>
              <option value="shopping">Products</option>
              <option value="ads">Ads</option>
              <option value="map">Local places</option>
              <option value="table">A table</option>
            </select>
            <button type="submit" className="underline">
              Go
            </button>
          </label>
        }
      />
      <SavedViews ctx={ctx} page="answers" query={q} />
      <Stack>
        {rows.length ? (
          <Card>
            <Table caption="Answers" head={["Date", "Prompt", "Engine", "You", "Tone", "Brands named", "Links", ""]}>
              {rows.slice(0, 50).map((a) => (
                <tr key={a.id}>
                  <Td className="whitespace-nowrap">{shortDate(a.day)}</Td>
                  <Td className="min-w-48">
                    <TextLink href={`/p/${projectId}/prompts/${a.prompt_id}`}>{a.prompt}</TextLink>
                  </Td>
                  <Td>{engineName(a.engine)}</Td>
                  <Td>{!a.has_answer ? <Badge>No AI answer</Badge> : a.own_mentioned ? <Badge tone="good">Named, position {a.own_position}</Badge> : <Badge tone="warn">Not named</Badge>}</Td>
                  <Td>{a.own_mentioned ? <Sentiment value={a.sentiment === null ? null : Number(a.sentiment)} /> : ""}</Td>
                  <Td>{(a.brands ?? []).join(", ") || "None"}</Td>
                  <Td>{a.citation_count}</Td>
                  <Td>
                    <TextLink href={`${here}/${a.id}`}>Read</TextLink>
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        ) : (
          <EmptyState title="No answers match">Try a longer date range.</EmptyState>
        )}
        <p className="flex gap-4">
          {page > 1 && <TextLink href={link(here, queryOf(f), extra, { page: String(page - 1) })}>Newer</TextLink>}
          {rows.length > 50 && <TextLink href={link(here, queryOf(f), extra, { page: String(page + 1) })}>Older</TextLink>}
        </p>
      </Stack>
    </>
  );
}
