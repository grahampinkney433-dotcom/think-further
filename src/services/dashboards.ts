import { z } from "zod";
import { json, type Row } from "@/lib/db";
import { notFound, UserError } from "@/lib/errors";
import { type Block, isWidget, loadBlocks, WIDGETS, type Widget, type WidgetKey } from "./blocks";
import { type Ctx, read, systemContext, write } from "./context";
import { type Filter, filterFrom, METRIC_LABELS } from "./measure";

const FilterShape = z.object({
  range: z.string().max(10).optional(),
  from: z.string().max(10).optional(),
  to: z.string().max(10).optional(),
  engine: z.string().max(40).optional(),
  topic: z.string().max(200).optional(),
  tag: z.string().max(200).optional(),
  country: z.string().max(2).optional(),
  branded: z.string().max(3).optional(),
  segment: z.string().max(40).optional(),
  persona: z.string().max(40).optional(),
  compare: z.string().max(4).optional(),
});
const WidgetShape = z.object({
  key: z.string().refine(isWidget, "Unknown block"),
  metric: z.enum(Object.keys(METRIC_LABELS) as [string, ...string[]]).optional(),
  title: z.string().max(120).optional(),
  text: z.string().max(3000).optional(),
});
export const DashboardShape = z.object({ filter: FilterShape.default({}), widgets: z.array(WidgetShape).max(24) });
export type DashboardConfig = { filter: Record<string, string | undefined>; widgets: Widget[] };

/** Ready-made layouts. A new dashboard starts from one of these. */
export const TEMPLATES: Record<string, { name: string; for: string; widgets: Widget[] }> = {
  overview: { name: "Overview", for: "The whole story on one page", widgets: ["headline", "trend", "news", "competitors", "engines", "revenue", "jobs"].map((key) => ({ key: key as WidgetKey })) },
  client: { name: "Client report", for: "What a client wants to know", widgets: ["headline", "trend", "news", "revenue", "competitors", "topics", "jobs"].map((key) => ({ key: key as WidgetKey })) },
  shop: { name: "Online shop", for: "Sales first", widgets: ["revenue", "revenue_engines", "headline", "trend", "topics", "sources"].map((key) => ({ key: key as WidgetKey })) },
  content: { name: "Content and PR", for: "What to write, and where to be named", widgets: ["prompts", "gaps", "sources", "source_types", "wrong"].map((key) => ({ key: key as WidgetKey })) },
  pitch: {
    name: "Pitch to a prospect",
    for: "How they look in AI today, and what you would do",
    widgets: [
      { key: "text", title: "Why this matters", text: "People now ask AI assistants what to buy and who to hire. We asked the questions your customers ask, and recorded every answer." },
      { key: "headline" },
      { key: "competitors" },
      { key: "engines" },
      { key: "topics" },
      { key: "gaps" },
      { key: "jobs", title: "What we would do first" },
    ],
  },
  blank: { name: "Empty", for: "Start from nothing", widgets: [] },
};

export const dashboards = (ctx: Ctx, kind: "dashboard" | "view" = "dashboard") =>
  read(ctx, (tx) => tx`select id, name, config, updated_at from dashboards where project_id = ${ctx.projectId} and kind = ${kind} order by created_at`);
export async function dashboard(ctx: Ctx, id: string): Promise<Row & { config: DashboardConfig }> {
  const [d] = await read(ctx, (tx) => tx`select * from dashboards where id = ${id} and project_id = ${ctx.projectId} and kind = 'dashboard'`);
  if (!d) throw notFound("That dashboard");
  return d as never;
}
const nameOf = (v: string): string => {
  const name = v.trim().slice(0, 80);
  if (!name) throw new UserError("Give it a name.");
  return name;
};
export async function createDashboard(ctx: Ctx, name: string, template: string): Promise<string> {
  const t = TEMPLATES[template] ?? TEMPLATES.overview;
  const [r] = await write(ctx, async (tx) => {
    const [{ n }] = await tx`select count(*)::int as n from dashboards where project_id = ${ctx.projectId}`;
    if (n >= 100) throw new UserError("That is a lot of dashboards. Remove one you no longer use first.");
    return tx`insert into dashboards (organisation_id, project_id, name, config, created_by) values (${ctx.organisationId}, ${ctx.projectId}, ${nameOf(name || t.name)}, ${json(tx, { filter: { range: "28" }, widgets: t.widgets })}, ${ctx.userId}) returning id`;
  });
  return r.id;
}
export async function saveDashboard(ctx: Ctx, id: string, name: string, config: unknown): Promise<void> {
  const c = DashboardShape.safeParse(config);
  if (!c.success) throw new UserError("Something in that layout was not right. Reload the page and try again.");
  const rows = await write(
    ctx,
    (tx) => tx`update dashboards set name = ${nameOf(name)}, config = ${json(tx, c.data)}, updated_at = now() where id = ${id} and project_id = ${ctx.projectId} and kind = 'dashboard' returning id`,
  );
  if (!rows.length) throw notFound("That dashboard");
}
export const removeDashboard = (ctx: Ctx, id: string) => write(ctx, (tx) => tx`delete from dashboards where id = ${id} and project_id = ${ctx.projectId}`);

export const dashboardFilter = (c: DashboardConfig, over: Record<string, string | undefined> = {}): Filter & { range: string } =>
  filterFrom({ ...c.filter, ...Object.fromEntries(Object.entries(over).filter(([, v]) => v)) });

/**
 * People with the client role and shared links cannot read order or lead rows. When someone on the team chooses to show revenue,
 * the totals are worked out for them, and no row ever leaves the server.
 */
export async function blocksFor(ctx: Ctx, f: Filter, widgets: Widget[], showMoney = true): Promise<Block[]> {
  const direct = ctx.actor === "system" || ["owner", "admin", "editor", "viewer"].includes(ctx.role);
  return loadBlocks(ctx, f, widgets, { money: showMoney, moneyCtx: direct || !showMoney ? ctx : await systemContext(ctx.projectId) });
}

// ---------- saved views: a page with its filters ----------
export const VIEW_PAGES = ["visibility", "prompts", "sources", "revenue", "answers"];
export async function saveView(ctx: Ctx, name: string, page: string, query: string): Promise<void> {
  if (!VIEW_PAGES.includes(page)) throw new UserError("That page cannot be saved.");
  const q = new URLSearchParams(query.slice(0, 1000)).toString();
  await write(ctx, async (tx) => {
    const [{ n }] = await tx`select count(*)::int as n from dashboards where project_id = ${ctx.projectId} and kind = 'view'`;
    if (n >= 50) throw new UserError("You have 50 saved views. Remove one first.");
    await tx`insert into dashboards (organisation_id, project_id, name, kind, config, created_by) values (${ctx.organisationId}, ${ctx.projectId}, ${nameOf(name)}, 'view', ${json(tx, { page, query: q })}, ${ctx.userId})`;
  });
}
export { WIDGETS };
