import type { Row } from "@/lib/db";
import { rate } from "@/lib/metrics";
import { type Ctx, read } from "./context";
import type { Filter } from "./measure";

const cond = (tx: any, ctx: Ctx, f: Filter & { type?: string }) => tx`c.project_id = ${ctx.projectId} and c.answered_on between ${f.from} and ${f.to} and coalesce(r.slot, 'scheduled') = 'scheduled'
  ${f.engine ? tx`and c.engine = ${f.engine}` : tx``} ${f.type ? tx`and c.source_type = ${f.type}` : tx``} ${f.topic ? tx`and coalesce(p.topic, 'No topic') = ${f.topic}` : tx``} ${f.country ? tx`and p.country = ${f.country}` : tx``} ${f.tag ? tx`and ${f.tag} = any(p.tags)` : tx``}`;
const FROM = "from citations c join prompts p on p.id = c.prompt_id join answers a on a.id = c.answer_id and a.answered_on = c.answered_on left join runs r on r.id = a.run_id";

export type SourceRow = {
  key: string;
  type: string;
  citations: number;
  answers: number;
  prompts: number;
  engines: string[];
  share: number;
  withOwn: number;
  title: string | null;
  brand: string | null;
};
/** Citation counts by website, host or page. `share` is of every link in the same answers. */
export async function sourceTable(
  ctx: Ctx,
  f: Filter & { type?: string },
  level: "domain" | "host" | "url",
  limit = 100,
  search?: string,
): Promise<{ rows: SourceRow[]; total: number; answers: number }> {
  return read(ctx, async (tx) => {
    const [t] = await tx`select count(*)::int as n, count(distinct c.answer_id)::int as answers ${tx.unsafe(FROM)} where ${cond(tx, ctx, { ...f, type: undefined })}`;
    const rows =
      await tx`select ${tx.unsafe(`c.${level}`)} as key, mode() within group (order by c.source_type) as type, count(*)::int as citations, count(distinct c.answer_id)::int as answers, count(distinct c.prompt_id)::int as prompts,
        array_agg(distinct c.engine) as engines, count(distinct c.answer_id) filter (where a.own_mentioned)::int as own, max(c.title) as title, (select name from brands b where b.id = (array_agg(c.brand_id) filter (where c.brand_id is not null))[1]) as brand
      ${tx.unsafe(FROM)} where ${cond(tx, ctx, f)} ${search ? tx`and ${tx.unsafe(`c.${level}`)} ilike ${`%${search.replace(/[%_\\]/g, "\\$&")}%`}` : tx``} group by 1 order by 3 desc, 1 limit ${limit}`;
    return {
      total: t.n,
      answers: t.answers,
      rows: rows.map((r: Row) => ({
        key: r.key,
        type: r.type,
        citations: r.citations,
        answers: r.answers,
        prompts: r.prompts,
        engines: r.engines,
        share: t.n ? r.citations / t.n : 0,
        withOwn: r.answers ? r.own / r.answers : 0,
        title: r.title,
        brand: r.brand,
      })),
    };
  });
}
export const sourceTypes = (ctx: Ctx, f: Filter) =>
  read(ctx, async (tx) => {
    const rows = await tx`select c.source_type as type, count(*)::int as n ${tx.unsafe(FROM)} where ${cond(tx, ctx, f)} group by 1 order by 2 desc`;
    const total = rows.reduce((s, r) => s + r.n, 0);
    return rows.map((r) => ({ type: r.type as string, n: r.n as number, share: r.n / total }));
  });

/** Citation gap: outside pages cited where a rival is named and you are not. */
export async function citationGap(ctx: Ctx, f: Filter, limit = 50): Promise<{ domain: string; url: string; title: string | null; type: string; answers: number; rivals: string[]; prompts: number }[]> {
  const rows = await read(
    ctx,
    (
      tx,
    ) => tx`select c.domain, mode() within group (order by c.url) as url, max(c.title) as title, mode() within group (order by c.source_type) as type, count(distinct c.answer_id)::int as answers, count(distinct c.prompt_id)::int as prompts,
      array(select distinct b.name from citations c2 join mentions m on m.answer_id = c2.answer_id and m.answered_on = c2.answered_on join brands b on b.id = m.brand_id and b.kind = 'competitor' where c2.project_id = ${ctx.projectId} and c2.domain = c.domain and c2.answered_on between ${f.from} and ${f.to} limit 5) as rivals
    ${tx.unsafe(FROM)} where ${cond(tx, ctx, f)} and c.source_type not in ('owned','competitor') and not a.own_mentioned
      and exists (select 1 from mentions m join brands b on b.id = m.brand_id and b.kind = 'competitor' where m.answer_id = a.id and m.answered_on = a.answered_on) group by c.domain order by 5 desc, 1 limit ${limit}`,
  );
  return rows as never;
}
/** Mention gap: prompts where a rival is named and you are not. */
export async function mentionGap(ctx: Ctx, f: Filter, rivalId?: string) {
  const rows = await read(
    ctx,
    (tx) => tx`with own as (select id from brands where project_id = ${ctx.projectId} and kind = 'own')
    select p.id, p.text, p.topic, sum(d.valid_answers) filter (where d.brand_id = (select id from own))::int as n, sum(d.mentions) filter (where d.brand_id = (select id from own))::int as mine,
      (select json_build_object('name', b.name, 'k', x.k) from (select brand_id, sum(mentions)::int as k from daily_metrics where project_id = ${ctx.projectId} and prompt_id = p.id and day between ${f.from} and ${f.to} ${f.engine ? tx`and engine = ${f.engine}` : tx``} group by 1) x
        join brands b on b.id = x.brand_id and b.kind = 'competitor' ${rivalId ? tx`and b.id::text = ${rivalId}` : tx``} order by x.k desc limit 1) as rival
    from daily_metrics d join prompts p on p.id = d.prompt_id where d.project_id = ${ctx.projectId} and d.day between ${f.from} and ${f.to} ${f.engine ? tx`and d.engine = ${f.engine}` : tx``} ${f.topic ? tx`and coalesce(p.topic, 'No topic') = ${f.topic}` : tx``} group by p.id`,
  );
  return rows
    .map((r) => ({
      id: r.id as string,
      text: r.text as string,
      topic: r.topic as string | null,
      own: rate(r.mine ?? 0, r.n ?? 0),
      rival: r.rival as { name: string; k: number } | null,
      theirs: rate(r.rival?.k ?? 0, r.n ?? 0),
    }))
    .filter((r) => (r.theirs.value ?? 0) > (r.own.value ?? 0))
    .sort((a, b) => (b.theirs.value ?? 0) - (b.own.value ?? 0) - ((a.theirs.value ?? 0) - (a.own.value ?? 0)));
}
