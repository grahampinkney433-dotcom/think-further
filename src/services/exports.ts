import { type Row, type Tx, withSession } from "@/lib/db";
import { forbidden, UserError } from "@/lib/errors";
import { assertAdmin, type Ctx, type OrgCtx, read } from "./context";
import type { Filter } from "./measure";

export type ColType = "text" | "number" | "date" | "yesno";
type Dataset = {
  name: string;
  help: string;
  /** Row-level sales and leads stay with the team. They are never given to API keys, client logins or shared links. */
  team?: boolean;
  columns: Record<string, ColType>;
  sql: (tx: Tx, ctx: Ctx, f: Filter) => ReturnType<Tx>;
};
const day = (tx: Tx, col: string, f: Filter) => tx`${tx.unsafe(col)} between ${f.from} and ${f.to}`;
/** Answer text is left out on purpose: our data suppliers let us show it here, but not pass it on. See docs/DECISIONS.md. */
export const DATASETS: Record<string, Dataset> = {
  daily_metrics: {
    name: "Daily results",
    help: "One row per day, prompt, assistant and brand. Add the counts up first, then divide.",
    columns: {
      day: "date",
      prompt_id: "text",
      prompt: "text",
      topic: "text",
      engine: "text",
      country: "text",
      brand: "text",
      brand_kind: "text",
      valid_answers: "number",
      mentions: "number",
      answers_with_citations: "number",
      citations: "number",
      recommended: "number",
      judged: "number",
      position_sum: "number",
      sentiment_sum: "number",
      sentiment_n: "number",
    },
    sql: (
      tx,
      ctx,
      f,
    ) => tx`select d.day::text as day, d.prompt_id, p.text as prompt, coalesce(p.topic, 'No topic') as topic, d.engine, d.country, b.name as brand, b.kind as brand_kind, d.valid_answers, d.mentions, d.answers_with_citations, d.citations, d.recommended, d.judged, d.position_sum, d.sentiment_sum::float as sentiment_sum, d.sentiment_n
      from daily_metrics d join prompts p on p.id = d.prompt_id join brands b on b.id = d.brand_id where d.project_id = ${ctx.projectId} and ${day(tx, "d.day", f)} order by d.day, d.prompt_id, d.engine, b.name, d.brand_id`,
  },
  prompts: {
    name: "Prompts",
    help: "Every tracked question and its settings.",
    columns: {
      id: "text",
      prompt: "text",
      status: "text",
      country: "text",
      city: "text",
      language: "text",
      topic: "text",
      tags: "text",
      intent: "text",
      funnel: "text",
      branded: "yesno",
      frequency: "text",
      demand: "number",
      created: "date",
    },
    sql: (tx, ctx) =>
      tx`select id, text as prompt, status, country, city, language, topic, array_to_string(tags, ', ') as tags, intent, funnel, branded, frequency, demand, created_at::date::text as created from prompts where project_id = ${ctx.projectId} and status <> 'suggested' order by created_at, id`,
  },
  answers: {
    name: "Answers",
    help: "What we found in each answer. The wording itself stays in the app.",
    columns: {
      id: "text",
      day: "date",
      engine: "text",
      country: "text",
      prompt_id: "text",
      prompt: "text",
      has_answer: "yesno",
      you_named: "yesno",
      you_cited: "yesno",
      your_position: "number",
      brands_named: "text",
      links: "number",
      sentiment: "number",
      recommended: "yesno",
    },
    sql: (tx, ctx, f) =>
      tx`select a.id, a.answered_on::text as day, a.engine, a.country, a.prompt_id, p.text as prompt, a.has_answer, a.own_mentioned as you_named, a.own_cited as you_cited, a.own_position as your_position,
      (select string_agg(b.name, ', ' order by m.position) from mentions m join brands b on b.id = m.brand_id where m.answer_id = a.id and m.answered_on = a.answered_on) as brands_named, a.citation_count as links, a.sentiment::float as sentiment, a.recommended
      from answers a join prompts p on p.id = a.prompt_id where a.project_id = ${ctx.projectId} and ${day(tx, "a.answered_on", f)} order by a.answered_on, a.id`,
  },
  citations: {
    name: "Links in answers",
    help: "Every page an assistant linked to.",
    columns: { day: "date", engine: "text", prompt_id: "text", answer_id: "text", position: "number", url: "text", website: "text", title: "text", type: "text" },
    sql: (tx, ctx, f) =>
      tx`select answered_on::text as day, engine, prompt_id, answer_id, position, url, domain as website, title, source_type as type from citations where project_id = ${ctx.projectId} and ${day(tx, "answered_on", f)} order by answered_on, answer_id, position, id`,
  },
  wrong_claims: {
    name: "Wrong claims",
    help: "What AI says that does not match your fact sheet.",
    columns: { about: "text", ai_says: "text", truth: "text", status: "text", severity: "text", answers: "number", first_seen: "date", last_seen: "date", fixed_on: "date", likely_source: "text" },
    sql: (tx, ctx) =>
      tx`select subject as about, wrong_claim as ai_says, correct_value as truth, status, severity, answers, first_seen::text as first_seen, last_seen::text as last_seen, resolved_on::text as fixed_on, source_url as likely_source from corrections where project_id = ${ctx.projectId} order by severity_score desc, id`,
  },
  tasks: {
    name: "Tasks",
    help: "Your task board.",
    columns: { title: "text", detail: "text", status: "text", due: "date", created: "date", finished: "date" },
    sql: (tx, ctx) =>
      tx`select title, detail, status, due_on::text as due, created_at::date::text as created, completed_at::date::text as finished from tasks where project_id = ${ctx.projectId} order by created_at, id`,
  },
  site_problems: {
    name: "Website problems",
    help: "What we found on your site, and whether it is fixed.",
    columns: { page: "text", problem: "text", severity: "text", status: "text", found: "text", fix: "text", fixed_on: "date" },
    sql: (tx, ctx) =>
      tx`select url as page, message as problem, severity, status, found, fix, fixed_at::date::text as fixed_on from audit_issues where project_id = ${ctx.projectId} order by url, check_id`,
  },
  visits: {
    name: "Visits by day",
    help: "Visits and sales from your analytics tool, by channel.",
    columns: { day: "date", source: "text", channel: "text", engine: "text", landing_page: "text", sessions: "number", key_events: "number", purchases: "number", revenue: "number", currency: "text" },
    sql: (tx, ctx, f) =>
      tx`select day::text as day, source_system as source, channel, engine, landing_page, sessions, key_events::float as key_events, purchases::float as purchases, revenue::float as revenue, currency from referral_daily where project_id = ${ctx.projectId} and ${day(tx, "day", f)} order by day, channel, landing_page`,
  },
  orders: {
    name: "Orders",
    help: "Order values and where each came from. No names, emails or addresses are held.",
    team: true,
    columns: {
      day: "date",
      order_id: "text",
      system: "text",
      channel: "text",
      engine: "text",
      landing_page: "text",
      value: "number",
      refunded: "number",
      currency: "text",
      new_customer: "yesno",
      products: "text",
    },
    sql: (tx, ctx, f) =>
      tx`select ordered_at::date::text as day, external_id as order_id, source_system as system, channel, engine, landing_page, gross::float as value, refunded::float as refunded, currency, is_new_customer as new_customer, array_to_string(skus, ', ') as products from orders where project_id = ${ctx.projectId} and ordered_at::date between ${f.from} and ${f.to} order by ordered_at, id`,
  },
  leads: {
    name: "Leads",
    help: "Lead stages and values. No names, emails or phone numbers are held.",
    team: true,
    columns: { day: "date", lead_id: "text", system: "text", channel: "text", engine: "text", landing_page: "text", stage: "text", value: "number", currency: "text", closed_on: "date" },
    sql: (tx, ctx, f) =>
      tx`select created_on::text as day, external_id as lead_id, source_system as system, channel, engine, landing_page, stage, value::float as value, currency, closed_on::text as closed_on from leads where project_id = ${ctx.projectId} and created_on between ${f.from} and ${f.to} order by created_on, id`,
  },
};
export const MAX_ROWS = 100_000;
const team = (ctx: Ctx) => ctx.actor === "system" || ["owner", "admin", "editor", "viewer"].includes(ctx.role);
export const datasetsFor = (ctx: Ctx): [string, Dataset][] => Object.entries(DATASETS).filter(([, d]) => !d.team || team(ctx));

export async function dataset(ctx: Ctx, key: string, f: Filter, o: { limit?: number; offset?: number } = {}): Promise<{ columns: Record<string, ColType>; rows: Row[]; more: boolean }> {
  const d = Object.hasOwn(DATASETS, key) ? DATASETS[key] : null;
  if (!d) throw new UserError(`Choose one of: ${Object.keys(DATASETS).join(", ")}.`, 404, "not_found");
  if (d.team && !team(ctx)) throw forbidden("Order and lead rows can only be downloaded by a member of the team, inside the app.");
  const limit = Math.min(o.limit ?? MAX_ROWS, MAX_ROWS);
  const rows = await read(ctx, (tx) => tx`select * from (${d.sql(tx, ctx, f)}) x limit ${limit + 1} offset ${Math.max(0, o.offset ?? 0)}`);
  return { columns: d.columns, rows: rows.slice(0, limit), more: rows.length > limit };
}

const TABLES: [string, string][] = [
  ["projects", "id, name, domain, country, language, industry, engines, kind, created_at"],
  ...[
    "brands",
    "prompts",
    "personas",
    "segments",
    "brand_facts",
    "brand_kits",
    "corrections",
    "tasks",
    "changes",
    "recommendations",
    "content_items",
    "annotations",
    "dashboards",
    "outreach",
    "ranked_threads",
    "web_mentions",
    "agent_visits",
    "workflows",
    "workflow_runs",
    "agent_memories",
  ].map((t): [string, string] => [t, "*"]),
  ["reports", "id, project_id, name, sections, cadence, recipients, enabled"],
  ...["audit_issues", "products", "orders", "leads", "declared_sources", "referral_daily", "search_daily", "daily_metrics"].map((t): [string, string] => [t, "*"]),
  ["edge_deployments", "id, project_id, url, version, status, similarity, created_at"],
  ["answers", "id, answered_on, project_id, prompt_id, engine, country, has_answer, features, own_mentioned, own_cited, own_position, citation_count, sentiment, recommended"],
  ["citations", "answered_on, project_id, answer_id, prompt_id, engine, position, url, title, source_type"],
];
/**
 * Everything a workspace holds, for moving elsewhere or a data request. Keys, tokens and passwords are never included.
 * It is written out a few thousand rows at a time, so a large agency's export does not have to fit in memory.
 * It does not need a live plan: people can always take their data with them.
 */
export async function workspaceExport(ctx: OrgCtx, put: (text: string) => Promise<void>): Promise<void> {
  assertAdmin(ctx);
  await withSession(ctx.session, async (tx) => {
    const head = {
      exported_at: new Date().toISOString(),
      note: "Answer text is left out because our data suppliers do not allow it to be passed on. You can read it in the app.",
      workspace: { id: ctx.organisationId, name: ctx.organisation.name, currency: ctx.organisation.currency },
      team: await tx`select p.email, p.name, m.role, m.created_at from members m join profiles p on p.id = m.user_id where m.organisation_id = ${ctx.organisationId}`,
    };
    await put(JSON.stringify(head).slice(0, -1));
    for (const [table, columns] of TABLES) {
      await put(`,\n${JSON.stringify(table)}:[`);
      let first = true;
      for await (const rows of tx`select ${tx.unsafe(columns)} from ${tx(table)} where organisation_id = ${ctx.organisationId}`.cursor(2000)) {
        await put((first ? "" : ",") + rows.map((r) => JSON.stringify(r)).join(",\n"));
        first = false;
      }
      await put("]");
    }
    await put("}");
  });
}
