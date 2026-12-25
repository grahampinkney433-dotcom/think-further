import { type Assumptions, addSpans, type Channel, type Influence, influence, type Span, type Week, worth } from "@/lib/attribution";
import { integrations as config } from "@/lib/config";
import type { Row, Tx } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { addDays, isoDay } from "@/lib/format";
import { type Rate, rate, share } from "@/lib/metrics";
import { audit, type Ctx, read, write } from "./context";
import { before, breakdown, type Filter, promptTable, summary } from "./measure";

export type Settings = { currency: string; window_days: number; model: "first" | "last" | "any"; include_refunds: boolean } & Record<
  "click_rate" | "conversion_rate" | "order_value",
  { low: number; high: number } | null
>;
export async function settings(ctx: Ctx): Promise<Settings> {
  const [r] = await read(ctx, (tx) => tx`select * from attribution_settings where project_id = ${ctx.projectId}`);
  const pair = (k: string) => (r?.[`${k}_low`] == null || r[`${k}_high`] == null ? null : { low: Number(r[`${k}_low`]), high: Number(r[`${k}_high`]) });
  return {
    currency: r?.currency ?? "GBP",
    window_days: r?.window_days ?? 30,
    model: r?.model ?? "last",
    include_refunds: r?.include_refunds ?? true,
    click_rate: pair("click_rate"),
    conversion_rate: pair("conversion_rate"),
    order_value: pair("order_value"),
  };
}
export async function saveSettings(ctx: Ctx, s: Settings): Promise<void> {
  if (!/^[A-Z]{3}$/.test(s.currency)) throw new UserError("Choose a currency.");
  if (!(s.window_days >= 1 && s.window_days <= 180)) throw new UserError("The window can be 1 to 180 days.");
  if (!["first", "last", "any"].includes(s.model)) throw new UserError("Choose which visit counts.");
  const cols: Row = {};
  for (const k of ["click_rate", "conversion_rate", "order_value"] as const) {
    const v = s[k];
    if (v && !(v.low >= 0 && v.low <= v.high && (k === "order_value" || v.high <= 1))) throw new UserError("Each low figure must be no higher than its high figure, and rates must be 100% or less.");
    cols[`${k}_low`] = v?.low ?? null;
    cols[`${k}_high`] = v?.high ?? null;
  }
  const row = {
    project_id: ctx.projectId,
    organisation_id: ctx.organisationId,
    currency: s.currency,
    window_days: Math.round(s.window_days),
    model: s.model,
    include_refunds: s.include_refunds,
    ...cols,
    updated_at: new Date(),
  };
  await write(ctx, (tx) => tx`insert into attribution_settings ${tx(row as never)} on conflict (project_id) do update set ${tx(row as never)}`);
  await audit(ctx, "attribution.changed");
}

// ---------- one row per sale or lead, with every layer of evidence kept apart ----------
type Kind = "order" | "lead";
/** `observed` and `declared` stay separate columns all the way to the page. An uploaded copy of an order a shop also sent is left out. */
function facts(tx: Tx, ctx: Ctx, s: Settings, kind: Kind, from: string, to: string) {
  const t = tx(kind === "order" ? "orders" : "leads");
  const on = kind === "order" ? tx`(r.ordered_at at time zone 'Europe/London')::date` : tx`r.created_on`;
  const seen = tx`(t.visit_ref is not null)`;
  const observed =
    s.model === "last"
      ? tx`(${seen} or r.channel is not distinct from 'ai')`
      : s.model === "first"
        ? tx`(case when r.first_channel is null then ${seen} else r.first_channel = 'ai' end)`
        : tx`(${seen} or r.channel is not distinct from 'ai' or r.first_channel is not distinct from 'ai')`;
  const engine = s.model === "first" ? tx`coalesce(r.first_engine, t.engine, r.engine, 'other_ai')` : tx`coalesce(t.engine, r.engine, r.first_engine, 'other_ai')`;
  const own =
    kind === "order"
      ? tx`app.convert(r.gross - ${s.include_refunds ? tx`r.refunded` : tx`0`}, r.currency, ${s.currency}, ${on}) as value, app.convert(r.margin, r.currency, ${s.currency}, ${on}) as margin, r.refunded > 0 as was_refunded,
        r.is_new_customer as is_new, coalesce(r.category, 'Not known') as category, r.skus, 'won' as stage, 'both' as record, null::date as closed_on`
      : tx`app.convert(r.value, r.currency, ${s.currency}, coalesce(r.closed_on, r.created_on)) as value, null::numeric as margin, false as was_refunded, null::boolean as is_new, 'Not known' as category, '{}'::text[] as skus, r.stage, r.record, r.closed_on`;
  const dates =
    kind === "order"
      ? tx`r.ordered_at >= ${from}::date - 1 and r.ordered_at < ${to}::date + 2 and ${on} between ${from} and ${to}`
      : tx`(r.created_on between ${from} and ${to} or r.closed_on between ${from} and ${to})`;
  return tx`(select r.id, r.source_system as system, ${on} as day, r.person_hash as person, ${observed} as observed, case when ${observed} then ${engine} end as engine,
      case when ${observed} then 'ai' else coalesce(${s.model === "first" ? tx`r.first_channel` : tx`r.channel`}, 'unknown') end as channel, coalesce(d.is_ai, false) as declared, d.engine as declared_engine, d.id is not null as asked,
      coalesce(t.landing_page, r.landing_page, 'Not known') as page, coalesce(r.segment, 'Not known') as segment, coalesce(r.region, 'Not known') as region, ${own}
    from ${t} r left join touches t on t.project_id = r.project_id and t.visit_ref = r.visit_ref and t.seen_at <= ${kind === "order" ? tx`r.ordered_at` : tx`r.created_on + 1`} and t.seen_at > ${kind === "order" ? tx`r.ordered_at` : tx`r.created_on`} - make_interval(days => ${s.window_days})
      left join declared_sources d on d.project_id = r.project_id and d.record_kind = ${kind} and d.record_ref = r.external_id
    where r.project_id = ${ctx.projectId} and ${dates} and not (r.source_system = 'csv' and exists (select 1 from ${t} x where x.project_id = r.project_id and x.external_id = r.external_id and x.source_system <> 'csv'))) f`;
}

export type Layer = { n: number; value: number };
export type Split = { total: Layer; observed: Layer; declared: Layer; both: Layer; either: Layer; asked: number };
const SPLIT = (tx: Tx, where = tx`true`) => tx`count(*) filter (where ${where})::int as total_n, coalesce(sum(value) filter (where ${where}), 0)::float as total_v,
  count(*) filter (where ${where} and observed)::int as observed_n, coalesce(sum(value) filter (where ${where} and observed), 0)::float as observed_v,
  count(*) filter (where ${where} and declared)::int as declared_n, coalesce(sum(value) filter (where ${where} and declared), 0)::float as declared_v,
  count(*) filter (where ${where} and observed and declared)::int as both_n, coalesce(sum(value) filter (where ${where} and observed and declared), 0)::float as both_v, count(*) filter (where ${where} and asked)::int as asked`;
const toSplit = (r: Row): Split => {
  const l = (k: string): Layer => ({ n: Number(r?.[`${k}_n`] ?? 0), value: Number(r?.[`${k}_v`] ?? 0) });
  const [total, observed, declared, both] = [l("total"), l("observed"), l("declared"), l("both")];
  return { total, observed, declared, both, either: { n: observed.n + declared.n - both.n, value: observed.value + declared.value - both.value }, asked: Number(r?.asked ?? 0) };
};
export type Site = { sessions: number; keyEvents: number; purchases: number; revenue: number };
export type Overview = {
  currency: string;
  orders: Split;
  leads: Split;
  qualified: Split;
  pipeline: Split;
  won: Split;
  unconverted: number;
  site: { system: string; ai: Site; all: Site } | null;
  google: { clicks: number; impressions: number } | null;
  loose: { answers: number; ai: number };
  /** The first day we hold sales for. A change is only shown when the whole earlier period is covered. */
  since: string | null;
};
async function siteTotals(tx: Tx, ctx: Ctx, s: Settings, f: Filter): Promise<Overview["site"]> {
  const rows =
    await tx`select source_system as system, channel = 'ai' as ai, sum(sessions)::int as sessions, sum(key_events)::float as key_events, sum(purchases)::float as purchases, coalesce(sum(app.convert(revenue, currency, ${s.currency}, day)), 0)::float as revenue
    from referral_daily where project_id = ${ctx.projectId} and day between ${f.from} and ${f.to} group by 1, 2`;
  // Two analytics tools count the same visits, so only one is ever used.
  const system = rows.some((r) => r.system === "ga4") ? "ga4" : rows[0]?.system;
  if (!system) return null;
  const sum = (list: Row[]): Site =>
    list.reduce((a: Site, r) => ({ sessions: a.sessions + r.sessions, keyEvents: a.keyEvents + r.key_events, purchases: a.purchases + r.purchases, revenue: a.revenue + r.revenue }), {
      sessions: 0,
      keyEvents: 0,
      purchases: 0,
      revenue: 0,
    });
  const mine = rows.filter((r) => r.system === system);
  return { system, ai: sum(mine.filter((r) => r.ai)), all: sum(mine) };
}
export async function overview(ctx: Ctx, f: Filter, given?: Settings): Promise<Overview> {
  const s = given ?? (await settings(ctx));
  return read(ctx, async (tx) => {
    const created = tx`day between ${f.from} and ${f.to}`,
      person = tx`record in ('lead', 'both')`,
      deal = tx`record in ('deal', 'both')`;
    const [o] = await tx`select ${SPLIT(tx)}, count(*) filter (where value is null)::int as lost from ${facts(tx, ctx, s, "order", f.from, f.to)}`;
    const lead = async (where: any) => (await tx`select ${SPLIT(tx, where)}, count(*) filter (where value is null)::int as lost from ${facts(tx, ctx, s, "lead", f.from, f.to)}`)[0];
    const l = await lead(tx`${created} and ${person}`);
    const [q, p, w] = [
      await lead(tx`${created} and ${person} and stage in ('qualified', 'opportunity', 'won')`),
      await lead(tx`${created} and ${deal} and stage = 'opportunity'`),
      await lead(tx`${deal} and stage = 'won' and coalesce(closed_on, day) between ${f.from} and ${f.to}`),
    ];
    const [g] =
      await tx`select sum(clicks)::int as clicks, sum(impressions)::int as impressions from google_ai_daily where project_id = ${ctx.projectId} and page = '' and day between ${f.from} and ${f.to}`;
    const [d] =
      await tx`select count(*)::int as answers, count(*) filter (where is_ai)::int as ai from declared_sources d where project_id = ${ctx.projectId} and declared_at::date between ${f.from} and ${f.to}
      and not exists (select 1 from orders o where o.project_id = d.project_id and d.record_kind = 'order' and o.external_id = d.record_ref) and not exists (select 1 from leads l where l.project_id = d.project_id and d.record_kind = 'lead' and l.external_id = d.record_ref)`;
    const [first] =
      await tx`select least((select min(ordered_at)::date from orders where project_id = ${ctx.projectId}), (select min(created_on) from leads where project_id = ${ctx.projectId}), (select min(day) from referral_daily where project_id = ${ctx.projectId}))::text as day`;
    return {
      since: first.day,
      currency: s.currency,
      orders: toSplit(o),
      leads: toSplit(l),
      qualified: toSplit(q),
      pipeline: toSplit(p),
      won: toSplit(w),
      unconverted: o.lost + l.lost,
      site: await siteTotals(tx, ctx, s, f),
      google: g.clicks === null ? null : { clicks: g.clicks, impressions: g.impressions },
      loose: { answers: d.answers, ai: d.ai },
    };
  });
}
/** The best single figure for "is AI making money?": the shop's own orders, else won deals, else the analytics tool. */
export type Headline = { from: "orders" | "deals" | "analytics"; currency: string; observed: number; total: number; share: number | null; declared: number; both: number };
export function headline(o: Overview): Headline | null {
  const of = (from: Headline["from"], x: Split): Headline => ({
    from,
    currency: o.currency,
    observed: x.observed.value,
    total: x.total.value,
    share: share(x.observed.value, x.total.value),
    declared: x.declared.value,
    both: x.both.value,
  });
  if (o.orders.total.n) return of("orders", o.orders);
  if (o.won.total.n) return of("deals", o.won);
  if (o.site?.all.revenue)
    return { from: "analytics", currency: o.currency, observed: o.site.ai.revenue, total: o.site.all.revenue, share: share(o.site.ai.revenue, o.site.all.revenue), declared: 0, both: 0 };
  return null;
}
export async function overviewWithTrend(ctx: Ctx, f: Filter) {
  const s = await settings(ctx);
  const [now, old] = await Promise.all([overview(ctx, f, s), overview(ctx, before(f), s)]);
  return { now, old, settings: s, headline: headline(now), oldHeadline: headline(old) };
}

export const CUTS = {
  engine: "AI assistant",
  page: "Landing page",
  category: "Product type",
  product: "Product",
  segment: "Customer segment",
  region: "Country",
  customer: "New or returning",
} as const;
export type Cut = keyof typeof CUTS;
export type CutRow = Split & { key: string };
export async function cut(ctx: Ctx, f: Filter, by: Cut, kind: Kind = "order", limit = 50): Promise<CutRow[]> {
  const s = await settings(ctx);
  return read(ctx, async (tx) => {
    const extra = kind === "lead" ? tx`and day between ${f.from} and ${f.to} and record in ('lead', 'both')` : tx``;
    if (by === "product") {
      // An order with three products counts a third towards each, so the column still adds up to the real total.
      const rows =
        await tx`select coalesce(p.title, x.sku) as key, count(*)::int as total_n, sum(value / n)::float as total_v, count(*) filter (where observed)::int as observed_n, coalesce(sum(value / n) filter (where observed), 0)::float as observed_v,
          count(*) filter (where declared)::int as declared_n, coalesce(sum(value / n) filter (where declared), 0)::float as declared_v, count(*) filter (where observed and declared)::int as both_n, coalesce(sum(value / n) filter (where observed and declared), 0)::float as both_v
        from (select value, observed, declared, unnest(case when skus = '{}' then array['Not known'] else skus end) as sku, greatest(1, cardinality(skus)) as n from ${facts(tx, ctx, s, kind, f.from, f.to)}) x left join products p on p.project_id = ${ctx.projectId} and p.sku = x.sku
        group by 1 order by observed_v desc, total_v desc limit ${limit}`;
      return rows.map((r) => ({ key: r.key, ...toSplit(r) }));
    }
    if (by === "engine") {
      const rows =
        await tx`select coalesce(engine, case when declared then declared_engine end) as key, ${SPLIT(tx)} from ${facts(tx, ctx, s, kind, f.from, f.to)} where (observed or declared) ${extra} group by 1 order by observed_v desc, declared_v desc limit ${limit}`;
      return rows.map((r) => ({ key: r.key ?? "other_ai", ...toSplit(r) }));
    }
    const col = {
      page: tx`page`,
      category: tx`category`,
      segment: tx`segment`,
      region: tx`region`,
      customer: tx`case when is_new then 'New' when is_new = false then 'Returning' else 'Not known' end`,
    }[by];
    const rows =
      await tx`select ${col} as key, ${SPLIT(tx)} from ${facts(tx, ctx, s, kind, f.from, f.to)} where true ${extra} group by 1 order by observed_v desc, observed_n desc, total_v desc limit ${limit}`;
    return rows.map((r) => ({ key: r.key, ...toSplit(r) }));
  });
}
/** AI revenue for each week, for the chart. */
export async function revenueSeries(ctx: Ctx, f: Filter): Promise<{ day: string; observed: number; declared: number; total: number }[]> {
  const s = await settings(ctx);
  return read(ctx, async (tx) => {
    const rows = await tx`select greatest(date_trunc('week', day)::date, ${f.from}::date)::text as day, ${SPLIT(tx)} from ${facts(tx, ctx, s, "order", f.from, f.to)} group by 1 order by 1`;
    return rows.map((r) => ({ day: r.day, observed: r.observed_v, declared: r.declared_v - r.both_v, total: r.total_v }));
  });
}

// ---------- quality ----------
export type Quality = {
  channel: Channel | "unknown";
  sessions: number;
  conversion: Rate | null;
  orders: number;
  orderValue: number | null;
  newShare: Rate | null;
  refunds: Rate | null;
  margin: number | null;
  lifetime: number | null;
  customers: number;
  leads: number;
  leadToSale: Rate | null;
  enough: boolean;
};
export async function quality(ctx: Ctx, f: Filter): Promise<Quality[]> {
  const s = await settings(ctx);
  return read(ctx, async (tx) => {
    const orders =
      await tx`select channel, count(*)::int as n, avg(value)::float as aov, count(*) filter (where is_new)::int as new_n, count(is_new)::int as new_of, count(*) filter (where was_refunded)::int as refunds,
        (sum(margin) / nullif(sum(value) filter (where margin is not null), 0))::float as margin from ${facts(tx, ctx, s, "order", f.from, f.to)} group by 1`;
    // Every order a customer has made, credited to the channel of their first one.
    const life =
      await tx`select channel, avg(v)::float as v, count(*)::int as n from (select (array_agg(channel order by day))[1] as channel, sum(value) as v from ${facts(tx, ctx, s, "order", "2000-01-01", f.to)} where person is not null group by person) x group by 1`;
    const leads =
      await tx`select channel, count(*)::int as n, count(*) filter (where stage = 'won')::int as won from ${facts(tx, ctx, s, "lead", f.from, f.to)} where day between ${f.from} and ${f.to} and record in ('lead', 'both') group by 1`;
    const deals = await tx`select count(*)::int as n from leads where project_id = ${ctx.projectId} and record = 'both'`;
    const visits =
      await tx`select channel, sum(sessions)::int as sessions, sum(purchases)::float as purchases, sum(key_events)::float as key_events from referral_daily where project_id = ${ctx.projectId} and day between ${f.from} and ${f.to}
      and source_system = (select case when bool_or(source_system = 'ga4') then 'ga4' else 'adobe' end from referral_daily where project_id = ${ctx.projectId}) group by 1`;
    const shop = visits.some((v) => v.purchases > 0);
    const at = (rows: Row[], c: string) => rows.find((r) => r.channel === c);
    return (["ai", "organic", "paid", "direct", "referral", "email", "social", "other", "unknown"] as const).flatMap((channel) => {
      const o = at(orders, channel),
        l = at(life, channel),
        d = at(leads, channel),
        v = at(visits, channel);
      if (!o && !d && !v) return [];
      return [
        {
          channel,
          sessions: v?.sessions ?? 0,
          conversion: v?.sessions ? rate(Math.min(v.sessions, Math.round(shop ? v.purchases : v.key_events)), v.sessions) : null,
          orders: o?.n ?? 0,
          orderValue: o?.aov ?? null,
          newShare: o?.new_of ? rate(o.new_n, o.new_of) : null,
          refunds: o ? rate(o.refunds, o.n) : null,
          margin: o?.margin ?? null,
          lifetime: l?.v ?? null,
          customers: l?.n ?? 0,
          leads: d?.n ?? 0,
          leadToSale: d && deals[0].n ? rate(d.won, d.n) : null,
          enough: Math.max(o?.n ?? 0, d?.n ?? 0) >= config.minOrdersForQuality,
        },
      ];
    });
  });
}

// ---------- estimates ----------
export type Basis = "yours" | "measured" | "guess";
export type Assumed = { click: Span; conversion: Span; orderValue: Span | null; basis: { click: Basis; conversion: Basis; orderValue: Basis }; currency: string };
/** The customer's own figure first, then one measured from their data, then our cautious guess. The page says which. */
export async function assumptions(ctx: Ctx, given?: Settings): Promise<Assumed> {
  const s = given ?? (await settings(ctx));
  const to = isoDay(),
    from = addDays(to, -180);
  const [site, value] = await read(ctx, async (tx) => [
    await siteTotals(tx, ctx, s, { from, to }),
    (
      await tx`select count(value)::int as n, avg(value)::float as mean, (stddev_samp(value) / sqrt(count(value)))::float as se from (select value from ${facts(tx, ctx, s, "order", from, to)} union all select value from ${facts(tx, ctx, s, "lead", from, to)} where stage = 'won' and value > 0) x where value > 0`
    )[0],
  ]);
  const guess = config.estimateDefaults;
  const sold = site && site.ai.sessions >= 200 ? rate(Math.min(site.ai.sessions, Math.round(site.ai.purchases)), site.ai.sessions) : null;
  const measured = sold?.k ? { low: sold.low as number, high: sold.high as number } : null;
  const orderValue = s.order_value ?? (value.n >= config.minOrdersForQuality ? { low: Math.max(0, value.mean - 1.96 * value.se), high: value.mean + 1.96 * value.se } : null);
  return {
    currency: s.currency,
    click: s.click_rate ?? { low: guess.clickRate[0], high: guess.clickRate[1] },
    conversion: s.conversion_rate ?? measured ?? { low: guess.conversionRate[0], high: guess.conversionRate[1] },
    orderValue,
    basis: { click: s.click_rate ? "yours" : "guess", conversion: s.conversion_rate ? "yours" : measured ? "measured" : "guess", orderValue: s.order_value ? "yours" : "measured" },
  };
}
export type Worth = { id: string; text: string; topic: string | null; demand: number | null; mentionRate: number | null; value: Span | null; win: Span | null; pages: number };
export type Worths = { rows: Worth[]; assumed: Assumed; total: Span | null; missingDemand: number; aiRevenue: Span };
const same = (engine: string) => (engine === "ai_overviews" || engine === "ai_mode" ? "google_ai" : engine);
/**
 * Two estimates for each prompt.
 * What it brings in a month: low counts only AI orders that landed on a page this prompt's answers link to, shared out by how often each prompt links there.
 * High adds the rest of the AI orders from the same assistant, shared out by how often each prompt names the brand and how many people ask it.
 * What better visibility could add: demand × gap × click rate × conversion rate × order value, for one month.
 */
export async function promptWorth(ctx: Ctx, f: Filter): Promise<Worths> {
  const s = await settings(ctx);
  const [assumed, prompts] = await Promise.all([assumptions(ctx, s), promptTable(ctx, f)]);
  const { sales, links, names } = await read(ctx, async (tx) => ({
    sales:
      await tx`select coalesce(engine, declared_engine, 'other_ai') as engine, page, coalesce(sum(value) filter (where observed), 0)::float as observed, coalesce(sum(value), 0)::float as v from ${facts(tx, ctx, s, "order", f.from, f.to)} where observed or declared group by 1, 2`,
    links:
      await tx`select c.prompt_id as id, c.engine, coalesce(nullif(rtrim(regexp_replace(c.url, '^https?://[^/]+|[?#].*$', '', 'g'), '/'), ''), '/') as page, count(*)::int as n from citations c join brands b on b.id = c.brand_id and b.kind <> 'competitor'
      where c.project_id = ${ctx.projectId} and c.answered_on between ${f.from} and ${f.to} group by 1, 2, 3`,
    names:
      await tx`select prompt_id as id, engine, sum(d.mentions)::int as n from daily_metrics d join brands b on b.id = d.brand_id and b.kind = 'own' where d.project_id = ${ctx.projectId} and day between ${f.from} and ${f.to} group by 1, 2`,
  }));
  const weight = new Map(prompts.map((p) => [p.id, Math.max(1, p.demand ?? 1)]));
  const low = new Map<string, number>(),
    high = new Map<string, number>(),
    pages = new Map<string, Set<string>>();
  const give = (to: Map<string, number>, list: { id: string; w: number }[], money: number): boolean => {
    const all = list.reduce((t, x) => t + x.w, 0);
    if (!all) return false;
    for (const x of list) to.set(x.id, (to.get(x.id) ?? 0) + (money * x.w) / all);
    return true;
  };
  const active = links.filter((l) => weight.has(l.id));
  for (const l of active) pages.set(l.id, (pages.get(l.id) ?? new Set()).add(l.page));
  for (const sale of sales) {
    const fits = (e: string) => sale.engine === "other_ai" || same(e) === same(sale.engine);
    const exact = active.filter((l) => l.page === sale.page && fits(l.engine)).map((l) => ({ id: l.id as string, w: l.n * (weight.get(l.id) as number) }));
    const matched = give(low, exact, sale.observed);
    const rest = matched ? sale.v - sale.observed : sale.v;
    const named = names.filter((n) => weight.has(n.id) && fits(n.engine)).map((n) => ({ id: n.id as string, w: n.n * (weight.get(n.id) as number) }));
    if (rest > 0) give(high, named, rest);
  }
  const model: Assumptions | null = assumed.orderValue && { click: assumed.click, conversion: assumed.conversion, orderValue: assumed.orderValue };
  const month = 30.4 / (Math.round((Date.parse(f.to) - Date.parse(f.from)) / 86_400_000) + 1);
  const rows = prompts.map((p): Worth => {
    const m = p.metrics?.mentionRate.value ?? null;
    const l = (low.get(p.id) ?? 0) * month;
    return {
      id: p.id,
      text: p.text,
      topic: p.topic,
      demand: p.demand,
      mentionRate: m,
      value: sales.length ? { low: l, high: l + (high.get(p.id) ?? 0) * month } : null,
      win: model && p.demand !== null && m !== null ? worth(p.demand, 1 - m, model) : null,
      pages: pages.get(p.id)?.size ?? 0,
    };
  });
  const wins = rows.flatMap((r) => (r.win ? [r.win] : []));
  return {
    rows: rows.sort((a, b) => (b.win?.high ?? -1) - (a.win?.high ?? -1)),
    assumed,
    total: wins.length ? addSpans(wins) : null,
    missingDemand: rows.filter((r) => r.demand === null).length,
    aiRevenue: { low: month * sales.reduce((t, x) => t + x.observed, 0), high: month * sales.reduce((t, x) => t + x.v, 0) },
  };
}
export type Market = { brand: string; own: boolean; share: Span; revenue: Span | null }[];
/** The same sum for every tracked brand: how much of the demand each one is named for. Needs demand figures. */
export async function market(ctx: Ctx, f: Filter): Promise<Market> {
  const [split, prompts, all, assumed] = await Promise.all([breakdown(ctx, f, "prompt"), promptTable(ctx, f), summary(ctx, f), assumptions(ctx)]);
  const demand = new Map(prompts.filter((p) => p.demand).map((p) => [p.id, p.demand as number]));
  const reach = all.brands.map(({ brand }) => ({
    brand: brand.name,
    own: brand.kind === "own",
    ...split.reduce(
      (t, x) => {
        const r = x.all.get(brand.id)?.mentionRate;
        const d = demand.get(x.key) ?? 0;
        return r?.value == null ? t : { low: t.low + d * (r.low as number), mid: t.mid + d * r.value, high: t.high + d * (r.high as number) };
      },
      { low: 0, mid: 0, high: 0 },
    ),
  }));
  const mid = reach.reduce((t, r) => t + r.mid, 0);
  if (!mid) return [];
  return reach
    .map((r) => ({
      brand: r.brand,
      own: r.own,
      share: { low: r.low / (r.low + mid - r.mid || 1), high: r.high / (r.high + mid - r.mid || 1) },
      revenue: assumed.orderValue && {
        low: r.low * assumed.click.low * assumed.conversion.low * assumed.orderValue.low,
        high: r.high * assumed.click.high * assumed.conversion.high * assumed.orderValue.high,
      },
    }))
    .sort((a, b) => b.share.high - a.share.high);
}
const plain = (s: string) => s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const HOLDOUT = "holdout";
/** Do branded searches follow visibility? Uses whole weeks only. Prompts tagged "holdout" are the control. */
export async function searchInfluence(ctx: Ctx): Promise<Influence> {
  const to = isoDay(),
    from = addDays(to, -7 * 104);
  const weeks = await read(ctx, async (tx) => {
    const own = await tx`select name, aliases from brands where project_id = ${ctx.projectId} and kind = 'own'`;
    const named = own.flatMap((b) => [b.name, ...b.aliases]).filter((x: string) => x.length > 2);
    if (!named.length) return [];
    const re = `\\m(${named.map(plain).join("|")})\\M`;
    return tx`with v as (select date_trunc('week', day)::date as w, sum(d.mentions) filter (where not ${HOLDOUT} = any(p.tags))::float / nullif(sum(d.valid_answers) filter (where not ${HOLDOUT} = any(p.tags)), 0) as visibility,
          sum(d.mentions) filter (where ${HOLDOUT} = any(p.tags))::float / nullif(sum(d.valid_answers) filter (where ${HOLDOUT} = any(p.tags)), 0) as holdout
        from daily_metrics d join prompts p on p.id = d.prompt_id join brands b on b.id = d.brand_id and b.kind = 'own' where d.project_id = ${ctx.projectId} and not p.branded and day >= ${from} group by 1),
      s as (select date_trunc('week', day)::date as w, count(distinct day) as days, coalesce(sum(clicks) filter (where query ~* ${re}), 0)::int as outcome, coalesce(sum(clicks) filter (where query !~* ${re}), 0)::int as control
        from search_daily where project_id = ${ctx.projectId} and query <> '' and day >= ${from} group by 1)
      select v.w::text as w, visibility, holdout, outcome, control from v join s using (w) where days = 7 order by 1`;
  });
  return influence(weeks as unknown as Week[], config.minWeeksForInfluence);
}

// ---------- check totals ----------
export type Reconciled = { month: string; store: Layer | null; site: Layer | null; difference: number | null; parts: number };
/** The shop is the truth. The analytics tool usually sees less, because some visitors block it. `parts` must equal the shop total. */
export async function reconcile(ctx: Ctx, f: Filter): Promise<{ rows: Reconciled[]; systems: Row[]; currency: string }> {
  const s = await settings(ctx);
  return read(ctx, async (tx) => {
    const store = await tx`select to_char(day, 'YYYY-MM') as month, count(*)::int as n, coalesce(sum(value), 0)::float as v from ${facts(tx, ctx, s, "order", f.from, f.to)} group by 1`;
    const parts =
      await tx`select month, sum(v)::float as v from (select to_char(day, 'YYYY-MM') as month, channel, sum(value) as v from ${facts(tx, ctx, s, "order", f.from, f.to)} group by 1, 2) x group by 1`;
    const site =
      await tx`select to_char(day, 'YYYY-MM') as month, sum(purchases)::float as n, coalesce(sum(app.convert(revenue, currency, ${s.currency}, day)), 0)::float as v from referral_daily where project_id = ${ctx.projectId} and day between ${f.from} and ${f.to}
      and source_system = (select case when bool_or(source_system = 'ga4') then 'ga4' else 'adobe' end from referral_daily where project_id = ${ctx.projectId}) group by 1`;
    const systems =
      await tx`select system, count(*)::int as n, count(*) filter (where value is null)::int as unconverted, min(day)::text as first, max(day)::text as last, coalesce(sum(value), 0)::float as v from ${facts(tx, ctx, s, "order", f.from, f.to)} group by 1`;
    const months = [...new Set([...store, ...site].map((r) => r.month as string))].sort();
    return {
      currency: s.currency,
      systems,
      rows: months.map((month) => {
        const a = store.find((r) => r.month === month),
          b = site.find((r) => r.month === month);
        return {
          month,
          store: a ? { n: a.n, value: a.v } : null,
          site: b ? { n: b.n, value: b.v } : null,
          difference: a?.v && b ? (b.v - a.v) / a.v : null,
          parts: parts.find((r) => r.month === month)?.v ?? 0,
        };
      }),
    };
  });
}
export { facts, SPLIT, toSplit };
