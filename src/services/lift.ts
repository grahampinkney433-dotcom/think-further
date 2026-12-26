import { audit as rules } from "@/lib/config";
import { db, json } from "@/lib/db";
import { cleanUrl } from "@/lib/domains";
import { UserError } from "@/lib/errors";
import { addDays, isoDay } from "@/lib/format";
import { log } from "@/lib/log";
import { difference, type Rate, rate } from "@/lib/metrics";
import { assertCanWrite, audit, type Ctx, read } from "./context";
import { lastDays } from "./measure";
import { HOLDOUT } from "./revenue";

export type Span = { value: number; low: number; high: number };
export type Lift = {
  before: Rate;
  after: Rate;
  controlBefore: Rate;
  controlAfter: Rate;
  lift: Span;
  verdict: "up" | "down" | "unclear";
  prompts: number;
  controls: number;
  modelChange: boolean;
  until: string;
};
type Cell = { id: string; bk: number; bn: number; ak: number; an: number };

const T95 = [12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.1, 2.09, 2.09];
const spread = (xs: number[]) => {
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  return { mean: m, v: xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) / xs.length };
};
/**
 * Change in the tested prompts minus the change in the control prompts, with a 95% interval.
 * Answers to one prompt resemble each other, so with three or more prompts on each side the spread between prompts is also used, and the wider interval wins.
 */
export function liftOf(test: Cell[], control: Cell[]): Omit<Lift, "modelChange" | "until"> | null {
  const sum = (c: Cell[], k: keyof Omit<Cell, "id">) => c.reduce((s, x) => s + x[k], 0);
  const [before, after] = [rate(sum(test, "bk"), sum(test, "bn")), rate(sum(test, "ak"), sum(test, "an"))];
  const [controlBefore, controlAfter] = [rate(sum(control, "bk"), sum(control, "bn")), rate(sum(control, "ak"), sum(control, "an"))];
  const a = difference(after, before),
    c = difference(controlAfter, controlBefore);
  if (!a || !c) return null;
  const value = a.value - c.value;
  let low = value - Math.hypot(a.value - a.low, c.high - c.value),
    high = value + Math.hypot(a.high - a.value, c.value - c.low);
  const moves = (cells: Cell[]) => cells.filter((x) => x.bn && x.an).map((x) => x.ak / x.an - x.bk / x.bn);
  const [t, k] = [moves(test), moves(control)];
  if (t.length >= 3 && k.length >= 3) {
    const [x, y] = [spread(t), spread(k)];
    const df = Math.min(t.length, k.length) - 1;
    const half = (T95[df - 1] ?? 1.96) * Math.sqrt(x.v + y.v);
    low = Math.min(low, value - half);
    high = Math.max(high, value + half);
  }
  low = Math.max(-1, low);
  high = Math.min(1, high);
  return { before, after, controlBefore, controlAfter, lift: { value, low, high }, verdict: low > 0 ? "up" : high < 0 ? "down" : "unclear", prompts: test.length, controls: control.length };
}

const cells = async (projectId: string, ids: string[], from: string, day: string, to: string): Promise<Cell[]> =>
  (await db()`select p.id, coalesce(sum(d.mentions) filter (where d.day < ${day}), 0)::int as bk, coalesce(sum(d.valid_answers) filter (where d.day < ${day}), 0)::int as bn,
      coalesce(sum(d.mentions) filter (where d.day > ${day}), 0)::int as ak, coalesce(sum(d.valid_answers) filter (where d.day > ${day}), 0)::int as an
    from prompts p left join daily_metrics d on d.prompt_id = p.id and d.project_id = p.project_id and d.day between ${from} and ${to} and d.brand_id = (select id from brands where project_id = ${projectId} and kind = 'own')
    where p.project_id = ${projectId} and p.id = any(${ids}::uuid[]) group by p.id`) as unknown as Cell[];

/** Prompts nobody worked on that were most like the tested ones before the change: same language and branding, nearest mention rate, similar purpose. */
export async function matchControls(ctx: Ctx, promptIds: string[], day: string, days: number): Promise<string[]> {
  const rows = await db()`with own as (select id from brands where project_id = ${ctx.projectId} and kind = 'own'), base as (
      select p.id, p.branded, p.intent, p.topic, p.country, p.tags, sum(d.mentions)::float / nullif(sum(d.valid_answers), 0) as r from prompts p join daily_metrics d on d.prompt_id = p.id and d.brand_id = (select id from own)
      where p.project_id = ${ctx.projectId} and p.status in ('active','paused') and d.day between ${day}::date - ${days}::int and ${day}::date - 1 group by p.id),
    test as (select * from base where id = any(${promptIds}::uuid[]))
    select b.id, min(abs(b.r - t.r) + case when b.intent <> t.intent then 0.05 else 0 end + case when b.country <> t.country then 0.1 else 0 end + case when coalesce(b.topic, '') = coalesce(t.topic, '') and b.topic is not null then 0.05 else 0 end - case when ${HOLDOUT} = any(b.tags) then 0.2 else 0 end) as gap
    from base b join test t on t.branded = b.branded where not (b.id = any(${promptIds}::uuid[]))
      and not exists (select 1 from changes c where c.project_id = ${ctx.projectId} and b.id = any(c.prompt_ids) and c.made_on between ${day}::date - ${days}::int and ${day}::date + ${days}::int)
    group by b.id order by 2 limit ${Math.min(rules.lift.maxControls, Math.max(rules.lift.minControls, promptIds.length * 3))}`;
  return rows.map((r) => r.id);
}

export type ChangeInput = { title: string; madeOn: string; url?: string; promptIds: string[]; days?: number; recommendationId?: string | null };
export async function recordChange(ctx: Ctx, i: ChangeInput): Promise<string> {
  assertCanWrite(ctx);
  const title = i.title.trim().slice(0, 200);
  const days = Math.min(60, Math.max(3, Math.round(i.days ?? 14)));
  if (!title) throw new UserError("Say what you changed.");
  if (!/^\d{4}-\d\d-\d\d$/.test(i.madeOn) || i.madeOn > isoDay() || i.madeOn < addDays(isoDay(), -365)) throw new UserError("Choose the day you made the change. It cannot be in the future.");
  const known = await read(ctx, (tx) => tx`select id from prompts where project_id = ${ctx.projectId} and id = any(${i.promptIds}::uuid[])`);
  if (!known.length) throw new UserError("Choose at least one prompt this change should help.");
  const ids = known.map((r) => r.id as string);
  const controls = await matchControls(ctx, ids, i.madeOn, days);
  const prediction = await predict(ctx, ids);
  const at = { organisation_id: ctx.organisationId, project_id: ctx.projectId };
  const [c] =
    await db()`insert into changes ${db()({ ...at, made_on: i.madeOn, title, url: i.url ? cleanUrl(i.url) : null, prompt_ids: ids, control_prompt_ids: controls, days, prediction: json(db(), prediction), created_by: ctx.userId, recommendation_id: i.recommendationId ?? null } as never)} returning id`;
  await db()`insert into annotations ${db()({ ...at, day: i.madeOn, kind: "change", text: title })}`;
  await audit(ctx, "change.recorded", title);
  await measureChange(c.id);
  return c.id;
}
/** Runs every day until the test period ends, so the page always shows the latest reading. */
export async function measureChange(id: string): Promise<Lift | null> {
  const [c] = await db()`select *, made_on::text as made_on from changes where id = ${id}`;
  if (!c) return null;
  const end = addDays(c.made_on, c.days),
    until = [end, isoDay()].sort()[0];
  const from = addDays(c.made_on, -c.days);
  const [test, control] = await Promise.all([cells(c.project_id, c.prompt_ids, from, c.made_on, until), cells(c.project_id, c.control_prompt_ids, from, c.made_on, until)]);
  const r = liftOf(test, control);
  const [m] = await db()`select count(*)::int as n from annotations where project_id = ${c.project_id} and kind = 'model_change' and day between ${from} and ${until}`;
  const result: Lift | null = r && { ...r, modelChange: m.n > 0, until };
  await db()`update changes set result = ${result ? json(db(), result) : null}, measured_at = ${isoDay() > end && result ? db()`coalesce(measured_at, now())` : null} where id = ${id}`;
  return result;
}
export async function measureAll(projects?: string[]): Promise<number> {
  const rows =
    await db()`select c.id from changes c join organisations o on o.id = c.organisation_id where c.measured_at is null and c.made_on > current_date - 90 and not o.is_demo ${projects ? db()`and c.project_id = any(${projects}::uuid[])` : db()``}`;
  for (const r of rows) await measureChange(r.id).catch((e) => log("error", "lift.failed", { reason: (e as Error).message }));
  return rows.length;
}
export const changes = (ctx: Ctx) =>
  read(
    ctx,
    (tx) => tx`select *, made_on::text as made_on, (made_on + days)::text as ends_on from changes where project_id = ${ctx.projectId} order by changes.made_on desc, created_at desc limit 100`,
  );
export const removeChange = async (ctx: Ctx, id: string): Promise<void> => {
  assertCanWrite(ctx);
  const [c] = await db()`delete from changes where id = ${id} and project_id = ${ctx.projectId} returning title, made_on::text as made_on`;
  if (c) await db()`delete from annotations where project_id = ${ctx.projectId} and kind = 'change' and day = ${c.made_on} and text = ${c.title}`;
};

export type Prediction = { basis: "past_changes" | "linked_prompts"; low: number; high: number; from: number } | { basis: "none"; why: string };
/**
 * What to expect before making a change. With three finished tests it uses their average. Otherwise it compares prompts that link to
 * this site with prompts that do not, and treats that gap as the most to hope for, because a link is not proof of cause.
 */
export async function predict(ctx: Ctx, promptIds: string[]): Promise<Prediction> {
  const past = await read(
    ctx,
    (tx) => tx`select (result->'lift'->>'value')::float as v from changes where project_id = ${ctx.projectId} and measured_at is not null and result is not null order by made_on desc limit 30`,
  );
  const now = await cells(ctx.projectId, promptIds, lastDays(28).from, addDays(isoDay(), 1), isoDay());
  const current = rate(
    now.reduce((s, c) => s + c.bk, 0),
    now.reduce((s, c) => s + c.bn, 0),
  );
  const room = 1 - (current.value ?? 0);
  if (past.length >= 3) {
    const { mean, v } = spread(past.map((p) => p.v));
    const half = (T95[past.length - 2] ?? 1.96) * Math.sqrt(v);
    return { basis: "past_changes", low: Math.max(-1, mean - half), high: Math.min(room, mean + half), from: past.length };
  }
  const f = lastDays(28);
  const [g] = await read(
    ctx,
    (tx) => tx`with x as (select prompt_id, sum(mentions)::float / nullif(sum(valid_answers), 0) as r, sum(citations) > 0 as linked from daily_metrics d join prompts p on p.id = d.prompt_id
      where d.project_id = ${ctx.projectId} and not p.branded and d.brand_id = (select id from brands where project_id = ${ctx.projectId} and kind = 'own') and d.day between ${f.from} and ${f.to} group by 1)
    select avg(r) filter (where linked) as yes, avg(r) filter (where not linked) as no, count(*) filter (where linked)::int as ny, count(*) filter (where not linked)::int as nn from x`,
  );
  if (g.ny < 3 || g.nn < 3) return { basis: "none", why: "We need three finished tests, or more prompts with and without links to your site." };
  const gap = Math.min(room, Number(g.yes) - Number(g.no));
  return gap > 0 ? { basis: "linked_prompts", low: 0, high: gap, from: g.ny + g.nn } : { basis: "none", why: "Prompts that link to your site do not name you more often than others so far." };
}
