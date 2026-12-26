import { z } from "zod";
import { sectorName } from "@/lib/config";
import type { Row } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { forbidden, UserError } from "@/lib/errors";
import { SOURCE_TYPES } from "@/lib/extract";
import { isoDay } from "@/lib/format";
import type { Metrics } from "@/lib/metrics";
import { corrections } from "./accuracy";
import { alertEvents } from "./alerts";
import { listAnswers } from "./answers";
import { benchmark } from "./benchmarks";
import { type Ctx, systemContext, write } from "./context";
import { DATASETS, dataset } from "./exports";
import { breakdown, type Filter, filterFrom, METRIC_LABELS, type Metric, promptTable, series, summary } from "./measure";
import { whatChanged } from "./news";
import { adLibrary, shelf, wrongPrices } from "./products";
import { addPrompts } from "./prompts";
import { recommendations } from "./recommend";
import { rankedThreads, subQueries, webMentions } from "./research";
import { cut, headline, overview } from "./revenue";
import { citationGap, sourceTable } from "./sources";
import { addTask, tasks } from "./tasks";

/**
 * One list of what can be asked for. The REST API, the MCP server and the assistant all call these same functions,
 * so access, quotas and definitions cannot differ between them. Anything with `write` changes data.
 */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();
const dates = {
  from: day.describe("First day, YYYY-MM-DD. Leave out for the last 28 days."),
  to: day.describe("Last day, YYYY-MM-DD."),
  range: z.enum(["7", "28", "90", "365"]).optional().describe("A number of days up to today, instead of from and to."),
};
const filters = {
  ...dates,
  engine: z.string().max(40).optional().describe("One AI assistant, such as chatgpt, gemini, ai_overviews, ai_mode or perplexity."),
  topic: z.string().max(200).optional(),
  tag: z.string().max(200).optional(),
  country: z.string().length(2).optional().describe("Two-letter country code."),
  branded: z.enum(["yes", "no"]).optional().describe("Only prompts that do, or do not, contain the brand's name."),
  compare: z.enum(["year"]).optional().describe("Compare with the same weeks a year earlier instead of the period just before."),
};
const page = { limit: z.coerce.number().int().min(1).max(500).default(100), offset: z.coerce.number().int().min(0).default(0) };
const filterOf = (i: Row): Filter => {
  const { range: _, ...f } = filterFrom(i as never);
  return f;
};
const rate = (r: Metrics["mentionRate"]) => ({ value: r.value, low: r.low, high: r.high, count: r.k, out_of: r.n });
const metricsOut = (m: Metrics) => ({
  score: m.score,
  mention_rate: rate(m.mentionRate),
  citation_rate: rate(m.citationRate),
  recommendation_rate: rate(m.recommendationRate),
  share_of_voice: m.shareOfVoice.value,
  average_position: m.averagePosition,
  sentiment: m.sentiment,
  valid_answers: m.validAnswers,
});
/** API keys and client logins get revenue totals and never rows, so the totals are worked out on their behalf. */
const moneyCtx = async (ctx: Ctx) => {
  if (ctx.role === "client") throw forbidden("Revenue is only shown to the team.");
  return ctx.role === "api" ? systemContext(ctx.projectId) : ctx;
};

export type Operation = {
  name: string;
  path: string;
  title: string;
  description: string;
  write?: boolean;
  input: z.ZodObject;
  run: (ctx: Ctx, input: any) => Promise<unknown>;
};
const op = <S extends z.ZodObject>(o: Omit<Operation, "input" | "run"> & { input: S; run: (ctx: Ctx, input: z.infer<S>) => Promise<unknown> }): Operation => o as unknown as Operation;

export const OPERATIONS: Operation[] = [
  op({
    name: "get_overview",
    path: "overview",
    title: "Overview",
    description:
      "The brand's AI visibility: score, mention rate, citation rate and more, with the same figures for each competitor and each AI assistant. Rates come with a 95% range. Evidence: Observed.",
    input: z.object(filters),
    run: async (ctx, i) => {
      const f = filterOf(i);
      const [s, engines] = await Promise.all([summary(ctx, f), breakdown(ctx, f, "engine")]);
      return {
        evidence: "Observed",
        from: f.from,
        to: f.to,
        brands: s.brands.map((b) => ({ id: b.brand.id, name: b.brand.name, is_you: b.brand.kind === "own", now: metricsOut(b.now), before: b.previous && metricsOut(b.previous) })),
        engines: engines.map((e) => ({ engine: e.key, you: metricsOut(e.own), most_named_competitor: e.leader && { name: e.leader.brand.name, mention_rate: e.leader.metrics.mentionRate.value } })),
      };
    },
  }),
  op({
    name: "get_trend",
    path: "trend",
    title: "A measure over time",
    description: "One measure for the brand and its competitors, day by day. Each point covers the seven days up to it.",
    input: z.object({ ...filters, metric: z.enum(Object.keys(METRIC_LABELS) as [Metric, ...Metric[]]).default("mentionRate") }),
    run: async (ctx, i) => {
      const f = filterOf(i);
      return { evidence: "Observed", metric: i.metric, from: f.from, to: f.to, brands: (await series(ctx, f, i.metric)).map((l) => ({ name: l.name, is_you: l.own, points: l.points })) };
    },
  }),
  op({
    name: "what_changed",
    path: "changes",
    title: "What changed",
    description: "Only moves bigger than normal variation, plus dated events such as fixed problems and finished tests.",
    input: z.object(dates),
    run: async (ctx, i) => ({ items: (await whatChanged(ctx, filterOf(i))).map((n) => ({ label: n.label, text: n.text, link: appUrl(n.href) })) }),
  }),
  op({
    name: "list_prompts",
    path: "prompts",
    title: "Prompts",
    description: "Tracked questions with the brand's results and an opportunity score from 0 to 100 (Estimated).",
    input: z.object({ ...filters, status: z.enum(["active", "paused", "archived"]).default("active"), search: z.string().max(200).optional(), ...page }),
    run: async (ctx, i) => {
      const rows = await promptTable(ctx, filterOf(i), { status: i.status, search: i.search });
      return {
        total: rows.length,
        items: rows.slice(i.offset, i.offset + i.limit).map((p) => ({
          id: p.id,
          prompt: p.text,
          topic: p.topic,
          tags: p.tags,
          country: p.country,
          language: p.language,
          intent: p.intent,
          demand: p.demand,
          opportunity: p.opportunity.score,
          results: p.metrics && metricsOut(p.metrics),
          strongest_competitor: p.leader,
        })),
      };
    },
  }),
  op({
    name: "list_answers",
    path: "answers",
    title: "Answers",
    description: "Single answers with what we found in each: who was named, in what order, and whether the brand was linked. Answer wording is not included; open the link to read it.",
    input: z.object({
      ...filters,
      prompt: z.uuid().optional().describe("Only answers to this prompt ID."),
      cited: z.enum(["yes"]).optional().describe("Only answers that link to the brand."),
      ...page,
    }),
    run: async (ctx, i) => ({
      items: (await listAnswers(ctx, { ...filterOf(i), prompt: i.prompt, cited: i.cited, limit: i.limit, offset: i.offset })).map((a) => ({
        id: a.id,
        day: a.day,
        engine: a.engine,
        country: a.country,
        prompt_id: a.prompt_id,
        prompt: a.prompt,
        has_answer: a.has_answer,
        you_named: a.own_mentioned,
        your_position: a.own_position,
        you_linked: a.own_cited,
        recommended: a.recommended,
        sentiment: a.sentiment === null ? null : Number(a.sentiment),
        brands_named: a.brands ?? [],
        links: a.citation_count,
        link: appUrl(`/p/${ctx.projectId}/answers/${a.id}`),
      })),
    }),
  }),
  op({
    name: "list_sources",
    path: "sources",
    title: "Websites AI links to",
    description: "The websites or pages assistants link to most, with the share of all links.",
    input: z.object({
      ...filters,
      level: z.enum(["domain", "host", "url"]).default("domain"),
      type: z.enum(SOURCE_TYPES as [string, ...string[]]).optional(),
      search: z.string().max(200).optional(),
      limit: page.limit,
    }),
    run: async (ctx, i) => {
      const t = await sourceTable(ctx, { ...filterOf(i), type: i.type }, i.level, i.limit, i.search);
      return { evidence: "Observed", total_links: t.total, items: t.rows };
    },
  }),
  op({
    name: "list_source_gaps",
    path: "source-gaps",
    title: "Pages that name competitors but not you",
    description: "Pages assistants link to in answers that name a competitor and leave the brand out. Good places to ask to be included.",
    input: z.object({ ...filters, limit: page.limit }),
    run: async (ctx, i) => ({ items: await citationGap(ctx, filterOf(i), i.limit) }),
  }),
  op({
    name: "get_revenue",
    path: "revenue",
    title: "Sales and leads from AI",
    description:
      "Totals for sales and leads that came from AI assistants. Observed (seen directly) and Declared (customers said so) are separate and overlap, so never add them. `both` is the overlap. No order or customer rows.",
    input: z.object(dates),
    run: async (ctx, i) => {
      const f = filterOf(i);
      const c = await moneyCtx(ctx);
      const [o, engines] = await Promise.all([overview(c, f), cut(c, f, "engine")]);
      return {
        from: f.from,
        to: f.to,
        currency: o.currency,
        headline: headline(o),
        orders: o.orders,
        leads: o.leads,
        won_deals: o.won,
        visits: o.site && { from_ai: o.site.ai.sessions, all: o.site.all.sessions, source: o.site.system },
        by_engine: engines.map((e) => ({ engine: e.key, observed: e.observed, declared: e.declared, both: e.both })),
        caveat: "Observed is the least AI brought in. Some AI apps hide where visitors came from, and Google Analytics counts clicks from Google's AI answers as normal search.",
      };
    },
  }),
  op({
    name: "list_actions",
    path: "actions",
    title: "What to do next",
    description: "Suggested jobs in order of likely gain, each with the reason and the evidence behind it.",
    input: z.object({ status: z.enum(["open", "planned", "done", "dismissed"]).default("open"), limit: page.limit }),
    run: async (ctx, i) => ({
      items: (await recommendations(ctx, i.status, i.limit)).map((r) => ({
        id: r.id,
        area: r.area,
        title: r.title,
        why: r.why,
        how: r.how,
        effort: r.effort,
        priority: Number(r.priority),
        evidence: r.evidence?.items ?? [],
        link: r.link && appUrl(r.link),
      })),
    }),
  }),
  op({
    name: "list_tasks",
    path: "tasks",
    title: "Tasks",
    description: "The team's task board.",
    input: z.object({}),
    run: async (ctx) => ({
      items: (await tasks(ctx)).map((t) => ({ id: t.id, title: t.title, detail: t.detail, status: t.status, due: t.due_on, link: appUrl(`/p/${ctx.projectId}/actions?view=tasks`) })),
    }),
  }),
  op({
    name: "list_wrong_claims",
    path: "wrong-claims",
    title: "Wrong claims",
    description: "Things AI assistants say that do not match the brand's fact sheet.",
    input: z.object({}),
    run: async (ctx) => ({
      items: (await corrections(ctx)).map((c) => ({
        id: c.id,
        about: c.subject,
        ai_says: c.wrong_claim,
        truth: c.correct_value,
        status: c.status,
        severity: c.severity,
        answers: c.answers,
        first_seen: c.first_seen,
        last_seen: c.last_seen,
        likely_source: c.source_url,
      })),
    }),
  }),
  op({
    name: "list_alerts",
    path: "alerts",
    title: "Alerts",
    description: "Alerts that have fired, newest first.",
    input: z.object({ limit: page.limit }),
    run: async (ctx, i) => ({ items: (await alertEvents(ctx, i.limit)).map((e) => ({ id: e.id, kind: e.kind, title: e.title, detail: e.detail, at: e.created_at, link: e.link && appUrl(e.link) })) }),
  }),
  op({
    name: "list_products",
    path: "products",
    title: "Products in shopping answers",
    description: "Which of the shop's products assistants show when people ask what to buy, with the price and shop shown, and which other products appear.",
    input: z.object({ ...dates, engine: filters.engine, limit: page.limit }),
    run: async (ctx, i) => {
      const s = await shelf(ctx, filterOf(i));
      return {
        evidence: "Observed",
        shopping_answers: s.answers,
        yours: s.yours.slice(0, i.limit).map((p) => ({
          sku: p.sku,
          title: p.title,
          shown: rate(p.shown),
          average_position: p.position,
          your_price: p.price,
          lowest_shown: p.low,
          highest_shown: p.high,
          currency: p.currency,
          shops_shown: p.merchants,
        })),
        others: s.others,
        wrong: (await wrongPrices(ctx, filterOf(i))).map(({ answerId, ...w }) => ({ ...w, link: appUrl(`/p/${ctx.projectId}/answers/${answerId}`) })),
      };
    },
  }),
  op({
    name: "list_ads",
    path: "ads",
    title: "Adverts beside answers",
    description: "Adverts seen beside answers to tracked questions, with the advertiser and how often each was seen.",
    input: z.object({ ...dates, engine: filters.engine, limit: page.limit }),
    run: async (ctx, i) => {
      const a = await adLibrary(ctx, filterOf(i));
      return { evidence: "Observed", answers: a.answers, answers_with_ads: a.answersWithAds, items: a.ads.slice(0, i.limit) };
    },
  }),
  op({
    name: "list_sub_queries",
    path: "sub-queries",
    title: "Searches assistants run",
    description: "The searches assistants run behind the scenes to answer tracked questions, whether a page on the brand's site covers each one, and how often the brand was linked when it ran.",
    input: z.object({ ...dates, limit: page.limit }),
    run: async (ctx, i) => ({
      items: (await subQueries(ctx, filterOf(i), i.limit)).rows.map((r) => ({
        search: r.query,
        times: r.times,
        prompts: r.prompts,
        engines: r.engines,
        covered: r.state,
        page: r.page?.url ?? null,
        linked: rate(r.linked),
      })),
    }),
  }),
  op({
    name: "list_threads",
    path: "threads",
    title: "Forum and video pages in Google",
    description: "Reddit, forum and video pages that rank in Google for tracked questions, and whether the title or preview names the brand.",
    input: z.object({ ...dates, channel: z.enum(["reddit", "youtube", "tiktok", "quora", "forum"]).optional() }),
    run: async (ctx, i) => ({
      items: (await rankedThreads(ctx, filterOf(i), { channel: i.channel })).map((t) => ({
        url: t.url,
        title: t.title,
        channel: t.channel,
        best_rank: t.rank,
        prompts: t.prompts,
        names_you: t.own,
        names_competitors: t.rivals,
        used_by_ai: t.cited,
      })),
    }),
  }),
  op({
    name: "list_web_mentions",
    path: "web-mentions",
    title: "Mentions on Reddit, YouTube, TikTok and the web",
    description: "Pages that name the brand or its main competitors, found by a weekly search.",
    input: z.object({ ...dates, channel: z.enum(["reddit", "youtube", "tiktok", "web"]).optional() }),
    run: async (ctx, i) => ({
      items: (await webMentions(ctx, filterOf(i), { channel: i.channel })).map((m) => ({
        brand: m.brand,
        channel: m.channel,
        url: m.url,
        title: m.title,
        first_seen: isoDay(m.first_seen),
        used_by_ai: m.used_by_ai,
      })),
    }),
  }),
  op({
    name: "get_benchmark",
    path: "benchmark",
    title: "Industry comparison",
    description: "How the brand's mention rate compares with other workspaces in the same industry and country, from pooled and anonymous results. Only for projects that have joined.",
    input: z.object({}),
    run: async (ctx) => {
      const b = await benchmark(ctx);
      return { joined: b.joined, industry: sectorName(b.sector), your_mention_rate: b.you, band: b.band, board: b.board };
    },
  }),
  op({
    name: "export_data",
    path: "export",
    title: "Raw tables",
    description: `Rows for a spreadsheet or dashboard. Tables: ${Object.entries(DATASETS)
      .filter(([, d]) => !d.team)
      .map(([k]) => k)
      .join(", ")}. Returns column types too. Keep asking with a higher offset while "more" is true.`,
    input: z.object({ ...dates, dataset: z.string().max(40), limit: z.coerce.number().int().min(1).max(10_000).default(1000), offset: page.offset }),
    run: async (ctx, i) => dataset(ctx, i.dataset, filterOf(i), { limit: i.limit, offset: i.offset }),
  }),
  op({
    name: "add_prompts",
    path: "prompts",
    title: "Add prompts",
    description: "Starts tracking new questions. Counts towards the plan's prompt limit. Never put a person's name or contact details in a prompt.",
    write: true,
    input: z.object({
      prompts: z
        .array(
          z.object({
            text: z.string().min(3).max(500),
            country: z.string().length(2).optional(),
            language: z.string().max(5).optional(),
            topic: z.string().max(200).optional(),
            tags: z.array(z.string().max(60)).max(20).optional(),
          }),
        )
        .min(1)
        .max(100),
    }),
    run: async (ctx, i) => addPrompts(ctx, i.prompts as never),
  }),
  op({
    name: "add_task",
    path: "tasks",
    title: "Add a task",
    description: "Puts a job on the team's task board.",
    write: true,
    input: z.object({ title: z.string().min(1).max(200), detail: z.string().max(4000).optional(), due_on: day }),
    run: async (ctx, i) => ({ id: await addTask(ctx, { title: i.title, detail: i.detail, dueOn: i.due_on }) }),
  }),
  op({
    name: "add_note",
    path: "notes",
    title: "Add a note to the charts",
    description: "Marks a day on every chart, such as a launch or a price change.",
    write: true,
    input: z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), text: z.string().min(1).max(120) }),
    run: async (ctx, i) => {
      const [r] = await write(ctx, (tx) => tx`insert into annotations (organisation_id, project_id, day, text) values (${ctx.organisationId}, ${ctx.projectId}, ${i.day}, ${i.text}) returning id`);
      return { id: r.id };
    },
  }),
];
export async function runOperation(ctx: Ctx, o: Operation, raw: unknown): Promise<unknown> {
  const parsed = o.input.safeParse(raw ?? {});
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    throw new UserError(`${i.path.join(".") || "Input"}: ${i.message}`, 400, "invalid_input");
  }
  return o.run(ctx, parsed.data);
}
