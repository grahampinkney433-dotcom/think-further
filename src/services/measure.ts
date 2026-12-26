import { scoring } from "@/lib/config";
import type { Row, Tx } from "@/lib/db";
import { addDays, isoDay } from "@/lib/format";
import { DEFAULT_WEIGHTS, EMPTY, type Metrics, metricsFor, type Opportunity, opportunity, rate, type Totals, type Trend, trend, type Weights } from "@/lib/metrics";
import { type Ctx, read } from "./context";

export type Filter = {
  from: string;
  to: string;
  engine?: string;
  topic?: string;
  tag?: string;
  country?: string;
  branded?: "yes" | "no";
  persona?: string;
  segment?: string;
  prompt?: string;
  compare?: "year";
};
export const lastDays = (n: number, to = isoDay()): { from: string; to: string } => ({ from: addDays(to, -(n - 1)), to });
/** What a period is compared with: the same number of days just before it, or the same weeks a year earlier (52 whole weeks, so weekdays line up). */
export const before = (f: Filter): Filter => {
  if (f.compare === "year") return { ...f, from: addDays(f.from, -364), to: addDays(f.to, -364) };
  const days = Math.round((Date.parse(f.to) - Date.parse(f.from)) / 86_400_000) + 1;
  return { ...f, from: addDays(f.from, -days), to: addDays(f.from, -1) };
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Reads filters from a web address. Anything odd falls back to the last 28 days. */
export function filterFrom(q: Record<string, string | string[] | undefined>): Filter & { range: string } {
  const v = (k: string) => {
    const x = q[k];
    return (Array.isArray(x) ? x[0] : x)?.slice(0, 200) || undefined;
  };
  const from = v("from"),
    to = v("to");
  const custom = from && to && DAY.test(from) && DAY.test(to) && from <= to;
  const range = custom ? "custom" : ["7", "28", "90", "365"].includes(v("range") ?? "") ? (v("range") as string) : "28";
  const branded = v("branded");
  return {
    ...(custom ? { from, to } : lastDays(Number(range))),
    range,
    engine: v("engine"),
    topic: v("topic"),
    tag: v("tag"),
    country: v("country"),
    segment: v("segment"),
    persona: v("persona"),
    branded: branded === "yes" || branded === "no" ? branded : undefined,
    compare: v("compare") === "year" ? "year" : undefined,
  };
}
export const beforeLabel = (f: Filter): string => (f.compare === "year" ? "a year earlier" : "the period before");

const COLUMNS = {
  day: "d.day::text",
  engine: "d.engine",
  brand: "d.brand_id",
  prompt: "d.prompt_id",
  country: "d.country",
  topic: "coalesce(p.topic, 'No topic')",
  segment: "p.segment_id",
  week: "date_trunc('week', d.day)::date::text",
} as const;
export type Dim = keyof typeof COLUMNS;
export const where = (tx: Tx, ctx: Ctx, f: Filter) => tx`d.project_id = ${ctx.projectId} and d.day between ${f.from} and ${f.to}
  ${f.engine ? tx`and d.engine = ${f.engine}` : tx``} ${f.country ? tx`and d.country = ${f.country}` : tx``} ${f.prompt ? tx`and d.prompt_id = ${f.prompt}` : tx``}
  ${f.topic ? tx`and coalesce(p.topic, 'No topic') = ${f.topic}` : tx``} ${f.tag ? tx`and ${f.tag} = any(p.tags)` : tx``}
  ${f.persona ? tx`and p.persona_id::text = ${f.persona}` : tx``} ${f.segment ? tx`and p.segment_id::text = ${f.segment}` : tx``} ${f.branded ? tx`and p.branded = ${f.branded === "yes"}` : tx``}`;

export type Sums = Totals & Partial<Record<Dim, string>>;
/** Sums of the daily totals, grouped any way a page needs. Rates are worked out afterwards, in lib/metrics.ts. */
export async function sums(ctx: Ctx, f: Filter, dims: Dim[]): Promise<Sums[]> {
  const rows = await read(ctx, (tx) => {
    const cols = dims.map((d) => `${COLUMNS[d]} as "${d}"`).join(", ");
    return tx`select ${dims.length ? tx.unsafe(`${cols},`) : tx``} sum(valid_answers)::int as "validAnswers", sum(no_answer)::int as "noAnswer", sum(failed_runs)::int as "failedRuns", sum(answers_with_citations)::int as "answersWithCitations",
        sum(mentions)::int as mentions, sum(citations)::int as citations, sum(position_sum)::int as "positionSum", sum(position_weight) as "positionWeight", sum(sentiment_sum) as "sentimentSum", sum(sentiment_n)::int as "sentimentN",
        sum(recommended)::int as recommended, sum(judged)::int as judged
      from daily_metrics d join prompts p on p.id = d.prompt_id where ${where(tx, ctx, f)} ${dims.length ? tx.unsafe(`group by ${dims.map((_, i) => i + 1).join(", ")}`) : tx``}`;
  });
  return rows as unknown as Sums[];
}
export type BrandRow = Row & { id: string; name: string; kind: string };
export const brands = async (ctx: Ctx): Promise<BrandRow[]> =>
  (await read(ctx, (tx) => tx`select * from brands where project_id = ${ctx.projectId} and status = 'active' order by (kind = 'own') desc, kind, created_at`)) as unknown as BrandRow[];
export const weightsOf = (ctx: Ctx): Weights => ({ ...DEFAULT_WEIGHTS, ...((ctx.project.score_weights as Weights | null) ?? {}) });

const tracked = (b: BrandRow) => b.kind === "own" || b.kind === "competitor";
/** Groups sums by one dimension and works out each brand's metrics within the group. */
function group(rows: Sums[], list: BrandRow[], key: (s: Sums) => string, weights: Weights): Map<string, Map<string, Metrics>> {
  const main = new Set(list.filter(tracked).map((b) => b.id));
  const groups = new Map<string, Map<string, Totals>>();
  for (const r of rows) {
    const g = groups.get(key(r)) ?? new Map<string, Totals>();
    const old = g.get(r.brand as string) ?? EMPTY;
    g.set(r.brand as string, Object.fromEntries(Object.keys(EMPTY).map((k) => [k, old[k as keyof Totals] + Number(r[k as keyof Totals] ?? 0)])) as Totals);
    groups.set(key(r), g);
  }
  return new Map(
    [...groups].map(([k, g]) => {
      const all = [...g]
        .filter(([id]) => main.has(id))
        .reduce((s, [, t]) => ({ mentions: s.mentions + t.mentions, positionWeight: s.positionWeight + t.positionWeight }), { mentions: 0, positionWeight: 0 });
      return [k, new Map([...g].map(([id, t]) => [id, metricsFor(t, all, weights)]))];
    }),
  );
}

export type BrandMetrics = { brand: BrandRow; now: Metrics; previous: Metrics | null; trend: Trend };
export type Summary = { own: BrandMetrics | null; brands: BrandMetrics[]; subBrands: BrandMetrics[]; hasData: boolean };
export async function summary(ctx: Ctx, f: Filter): Promise<Summary> {
  const [list, now, old] = await Promise.all([brands(ctx), sums(ctx, f, ["brand"]), sums(ctx, before(f), ["brand"])]);
  const w = weightsOf(ctx);
  const a = group(now, list, () => "", w).get(""),
    b = group(old, list, () => "", w).get("");
  const rows = list.flatMap((brand) => {
    const n = a?.get(brand.id);
    if (!n) return [];
    const p = b?.get(brand.id) ?? null;
    return [{ brand, now: n, previous: p, trend: p ? trend(n.mentionRate, p.mentionRate) : null }];
  });
  const by = (x: BrandMetrics, y: BrandMetrics) => (y.now.mentionRate.value ?? 0) - (x.now.mentionRate.value ?? 0);
  return {
    own: rows.find((r) => r.brand.kind === "own") ?? null,
    brands: rows.filter((r) => tracked(r.brand)).sort(by),
    subBrands: rows.filter((r) => !tracked(r.brand)).sort(by),
    hasData: rows.some((r) => r.now.validAnswers > 0),
  };
}

export type Breakdown = { key: string; own: Metrics; leader: { brand: BrandRow; metrics: Metrics } | null; all: Map<string, Metrics> };
/** Your numbers split by engine, topic, country, prompt or segment, with the strongest competitor in each. */
export async function breakdown(ctx: Ctx, f: Filter, by: Dim): Promise<Breakdown[]> {
  const [list, rows] = await Promise.all([brands(ctx), sums(ctx, f, [by, "brand"])]);
  const ownId = list.find((b) => b.kind === "own")?.id ?? "";
  return [...group(rows, list, (s) => String(s[by] ?? ""), weightsOf(ctx))].flatMap(([key, g]) => {
    const own = g.get(ownId);
    if (!own) return [];
    const rivals = list
      .filter((b) => b.kind === "competitor")
      .flatMap((brand) => {
        const metrics = g.get(brand.id);
        return metrics?.mentionRate.value ? [{ brand, metrics }] : [];
      });
    rivals.sort((x, y) => (y.metrics.mentionRate.value ?? 0) - (x.metrics.mentionRate.value ?? 0));
    return [{ key, own, leader: rivals[0] ?? null, all: g }];
  });
}

export type Metric = "mentionRate" | "citationRate" | "shareOfVoice" | "recommendationRate" | "score" | "sentiment" | "averagePosition";
export const METRIC_LABELS: Record<Metric, string> = {
  mentionRate: "Mention rate",
  citationRate: "Citation rate",
  shareOfVoice: "Share of voice",
  recommendationRate: "Recommendation rate",
  score: "Alugence Score",
  sentiment: "Sentiment",
  averagePosition: "Average position",
};
export const metricValue = (m: Metrics, k: Metric): { value: number | null; low?: number; high?: number } => {
  const v = m[k];
  return v !== null && typeof v === "object" ? { value: v.value, low: v.low ?? undefined, high: v.high ?? undefined } : { value: v as number | null };
};
export type SeriesOut = { name: string; own: boolean; brandId: string; points: { day: string; value: number | null; low?: number; high?: number }[] };
/** One line per brand. Each point covers the 7 days up to it, because a single day is too few answers to trust. */
export async function series(ctx: Ctx, f: Filter, metric: Metric = "mentionRate", brandIds?: string[], window = 7): Promise<SeriesOut[]> {
  const [list, rows] = await Promise.all([brands(ctx), sums(ctx, { ...f, from: addDays(f.from, -(window - 1)) }, ["day", "brand"])]);
  const w = weightsOf(ctx);
  const byDay = new Map<string, Sums[]>();
  for (const r of rows) byDay.set(r.day as string, [...(byDay.get(r.day as string) ?? []), r]);
  const days: string[] = [];
  for (let d = f.from; d <= f.to; d = addDays(d, 1)) days.push(d);
  const first = rows.map((r) => r.day as string).sort()[0];
  const perDay = days
    .filter((d) => first && d >= first)
    .map((d) => {
      const set: Sums[] = [];
      for (let i = 0; i < window; i++) set.push(...(byDay.get(addDays(d, -i)) ?? []));
      return { d, g: group(set, list, () => "", w).get("") };
    });
  const mine = list.filter(tracked);
  const chosen = brandIds ? list.filter((b) => brandIds.includes(b.id) || b.kind === "own") : mine;
  return chosen.map((b) => ({
    name: b.name,
    own: b.kind === "own",
    brandId: b.id,
    points: perDay.map(({ d, g }) => {
      const m = g?.get(b.id);
      return { day: d, ...(m ? metricValue(m, metric) : { value: null }) };
    }),
  }));
}
export const annotations = (ctx: Ctx, f: Filter) =>
  read(
    ctx,
    (tx) =>
      tx`select id, day::text as day, text, kind, engine from annotations where project_id = ${ctx.projectId} and day between ${f.from} and ${f.to} ${f.engine ? tx`and (engine is null or engine = ${f.engine})` : tx``} order by day`,
  );

export type PromptRow = Row & { id: string; text: string; metrics: Metrics | null; opportunity: Opportunity; leader: { name: string; rate: number } | null };
/** Prompts with their numbers and priority. */
export async function promptTable(ctx: Ctx, f: Filter, o: { status?: string; search?: string } = {}): Promise<PromptRow[]> {
  const [rows, split, shares] = await Promise.all([
    read(
      ctx,
      (tx) => tx`select p.*, s.name as persona_name from prompts p left join personas s on s.id = p.persona_id where p.project_id = ${ctx.projectId}
      and p.status = ${o.status ?? "active"} ${o.search ? tx`and p.text ilike ${`%${o.search.replace(/[%_\\]/g, "\\$&")}%`}` : tx``}
      ${f.topic ? tx`and coalesce(p.topic, 'No topic') = ${f.topic}` : tx``} ${f.tag ? tx`and ${f.tag} = any(p.tags)` : tx``} ${f.country ? tx`and p.country = ${f.country}` : tx``} ${f.branded ? tx`and p.branded = ${f.branded === "yes"}` : tx``} ${f.prompt ? tx`and p.id = ${f.prompt}` : tx``} order by p.created_at`,
    ),
    breakdown(ctx, f, "prompt"),
    read(
      ctx,
      (tx) =>
        tx`select prompt_id, max(n)::float / sum(n) as top from (select prompt_id, domain, count(*) as n from citations where project_id = ${ctx.projectId} and answered_on between ${f.from} and ${f.to} group by 1, 2) x group by 1`,
    ),
  ]);
  const by = new Map(split.map((s) => [s.key, s]));
  const top = new Map(shares.map((s) => [s.prompt_id, Number(s.top)]));
  const demandTop = Math.max(0, ...rows.map((r) => r.demand ?? 0));
  return rows.map((r) => {
    const b = by.get(r.id);
    return {
      ...(r as PromptRow),
      metrics: b?.own ?? null,
      leader: b?.leader ? { name: b.leader.brand.name, rate: b.leader.metrics.mentionRate.value ?? 0 } : null,
      opportunity: opportunity({
        demand: r.demand,
        demandTop,
        commercialValue: r.commercial_value,
        intent: r.intent,
        mentionRate: b?.own.mentionRate.value ?? null,
        topCompetitorRate: b ? (b.leader?.metrics.mentionRate.value ?? 0) : null,
        topSourceShare: top.get(r.id) ?? null,
      }),
    };
  });
}
export const facets = (ctx: Ctx) =>
  read(ctx, async (tx) => {
    const [r] = await tx`select coalesce(array_agg(distinct coalesce(topic, 'No topic')) , '{}') as topics, coalesce(array_agg(distinct country), '{}') as countries,
    (select coalesce(array_agg(distinct t), '{}') from prompts q, unnest(q.tags) t where q.project_id = ${ctx.projectId} and q.status <> 'archived') as tags from prompts where project_id = ${ctx.projectId} and status in ('active','paused')`;
    return r as unknown as { topics: string[]; countries: string[]; tags: string[] };
  });
export const lastUpdated = async (ctx: Ctx): Promise<Date | null> =>
  (await read(ctx, (tx) => tx`select max(analysed_at) as at from answers where project_id = ${ctx.projectId} and answered_on > current_date - 45`))[0].at;
export async function progress(ctx: Ctx): Promise<{ total: number; done: number; failed: number; justIn: boolean }> {
  const [r] = await read(
    ctx,
    (tx) =>
      tx`select count(*)::int as total, count(*) filter (where status = 'done')::int as done, count(*) filter (where status = 'failed')::int as failed, coalesce(max(finished_at) > now() - interval '10 minutes', false) as "justIn" from runs where project_id = ${ctx.projectId} and run_on = (select max(run_on) from runs where project_id = ${ctx.projectId} and slot = 'scheduled') and slot = 'scheduled'`,
  );
  return r as never;
}
export { rate, scoring };
