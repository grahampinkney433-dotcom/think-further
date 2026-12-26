import { CORE_ENGINES, sectorName } from "@/lib/config";
import { asService, db, json, type Row } from "@/lib/db";
import { domainOf } from "@/lib/domains";
import { UserError } from "@/lib/errors";
import { findMentions, type TrackedBrand } from "@/lib/extract";
import { addDays, isoDay } from "@/lib/format";
import { rate } from "@/lib/metrics";
import { fold } from "@/lib/text";
import { audit, type Ctx, write } from "./context";
import { lastDays, summary } from "./measure";

/** A group smaller than this is never shown, because its members could work out each other's results. */
export const MIN_WORKSPACES = 5;
const MIN_ANSWERS = 200;
/** No one workspace may supply more than this share of a group's answers. */
const MAX_SHARE = 0.3;
const PER_WORKSPACE = 400;
const SHOWN = 20;
export type Board = {
  quartiles: { p25: number; p50: number; p75: number };
  brands: { name: string; domain: string | null; mentions: number; rate: number; low: number; high: number }[];
  engines: { engine: string; answers: number }[];
};

export async function joinBenchmarks(ctx: Ctx, sector: string | null): Promise<void> {
  if (sector && !sectorName(sector)) throw new UserError("Choose your industry.");
  if (sector && ctx.project.kind === "pitch") throw new UserError("Pitch projects cannot join. Turn it into a client project first.");
  await write(ctx, (tx) => tx`update projects set benchmark_opt_in = ${Boolean(sector)}, sector = coalesce(${sector}, sector) where id = ${ctx.projectId}`);
  await audit(ctx, sector ? "benchmarks.joined" : "benchmarks.left", sector);
}

/**
 * P19: once a week, pools answers from workspaces that chose to join. Only answers to questions with no brand in them count.
 * It keeps brand totals and quartiles. It never keeps a question, a workspace or who tracked what.
 */
export async function buildBenchmarks(today = isoDay()): Promise<{ groups: number }> {
  const from = addDays(today, -28);
  const projects =
    await db()`select p.id, p.organisation_id, p.sector, p.country from projects p join organisations o on o.id = p.organisation_id where p.benchmark_opt_in and p.sector is not null and p.archived_at is null and p.kind = 'client' and not o.is_demo`;
  const groups = new Map<string, Row[]>();
  for (const p of projects) groups.set(`${p.sector}|${p.country}`, [...(groups.get(`${p.sector}|${p.country}`) ?? []), p]);
  let made = 0;
  for (const [key, members] of groups) {
    const [sector, country] = key.split("|");
    const board = await pool(members, from, today, country);
    if (!board) {
      await db()`delete from benchmarks where sector = ${sector} and country = ${country} and day < ${addDays(today, -35)}`;
      continue;
    }
    await db()`insert into benchmarks (sector, country, day, workspaces, answers, payload) values (${sector}, ${country}, ${today}, ${board.workspaces}, ${board.answers}, ${json(db(), board.payload)})
      on conflict (sector, country, day) do update set workspaces = excluded.workspaces, answers = excluded.answers, payload = excluded.payload`;
    made++;
  }
  return { groups: made };
}
async function pool(members: Row[], from: string, to: string, country: string): Promise<{ workspaces: number; answers: number; payload: Board } | null> {
  if (new Set(members.map((m) => m.organisation_id)).size < MIN_WORKSPACES) return null;
  const engines = CORE_ENGINES.map((e) => e.id);
  // One row for each answer, even when several members asked the same question.
  const rows = await db()`select distinct on (a.raw_answer_id) a.raw_answer_id as id, a.organisation_id as org, a.engine, r.markdown from (
      select a.*, row_number() over (partition by a.organisation_id order by md5(a.id::text)) as n from answers a join prompts p on p.id = a.prompt_id
      where a.project_id = any(${members.map((m) => m.id)}::uuid[]) and a.answered_on between ${from} and ${to} and a.has_answer and not p.branded and p.persona_id is null and p.country = ${country} and a.engine = any(${engines})
    ) a join raw_answers r on r.id = a.raw_answer_id and r.answered_on = a.answered_on where a.n <= ${PER_WORKSPACE} and not r.private order by a.raw_answer_id, md5(a.organisation_id::text)`;
  const byOrg = new Map<string, Row[]>();
  for (const r of rows) byOrg.set(r.org, [...(byOrg.get(r.org) ?? []), r]);
  if (byOrg.size < MIN_WORKSPACES) return null;
  // Take the same number at most from each, so a busy workspace cannot set the picture.
  let cap = PER_WORKSPACE;
  const total = (c: number) => [...byOrg.values()].reduce((s, l) => s + Math.min(l.length, c), 0);
  while (cap > 1 && cap > total(cap) * MAX_SHARE) cap--;
  const used = [...byOrg.values()].flatMap((l) => l.slice(0, cap));
  if (used.length < MIN_ANSWERS) return null;

  const tracked =
    await db()`select name, aliases, domains, context_words, exclude_phrases, kind from brands where project_id = any(${members.map((m) => m.id)}::uuid[]) and status = 'active' and kind in ('own','competitor')`;
  const unique = new Map<string, TrackedBrand>();
  for (const b of tracked) {
    const k = (b.domains[0] && domainOf(b.domains[0])) || fold(b.name);
    const same = unique.get(k);
    if (same) same.aliases = [...new Set([...same.aliases, ...b.aliases, b.name].filter((a) => a !== same.name))];
    else unique.set(k, { id: k, kind: "competitor", name: b.name, aliases: [...b.aliases], domains: b.domains, context_words: b.context_words, exclude_phrases: b.exclude_phrases });
  }
  const list = [...unique.values()];
  const hits = new Map<string, { n: number; orgs: Set<string> }>();
  for (const r of used)
    for (const m of findMentions(r.markdown, list).mentions) {
      const h = hits.get(m.brandId) ?? { n: 0, orgs: new Set<string>() };
      h.n++;
      h.orgs.add(r.org);
      hits.set(m.brandId, h);
    }
  const own =
    await db()`select sum(d.mentions)::float / nullif(sum(d.valid_answers), 0) as v from daily_metrics d join brands b on b.id = d.brand_id and b.kind = 'own' join prompts p on p.id = d.prompt_id
    where d.project_id = any(${members.map((m) => m.id)}::uuid[]) and d.day between ${from} and ${to} and not p.branded and p.persona_id is null group by d.organisation_id having sum(d.valid_answers) >= 20`;
  const values = own.map((o) => Number(o.v)).sort((a, b) => a - b);
  if (values.length < MIN_WORKSPACES) return null;
  // Rounded to whole five-point steps, so one member's exact figure cannot be read off.
  const at = (q: number) => {
    const i = (values.length - 1) * q;
    const v = values[Math.floor(i)] + (values[Math.ceil(i)] - values[Math.floor(i)]) * (i % 1);
    return Math.round(v * 20) / 20;
  };
  return {
    workspaces: byOrg.size,
    answers: used.length,
    payload: {
      quartiles: { p25: at(0.25), p50: at(0.5), p75: at(0.75) },
      // A brand shows only when answers from three or more workspaces named it, so nobody's private watch list leaks.
      brands: [...hits]
        .filter(([, h]) => h.orgs.size >= 3)
        .sort((a, b) => b[1].n - a[1].n)
        .slice(0, SHOWN)
        .map(([k, h]) => {
          const b = unique.get(k) as TrackedBrand;
          const r = rate(h.n, used.length);
          return { name: b.name, domain: b.domains[0] ?? null, mentions: h.n, rate: r.value as number, low: r.low as number, high: r.high as number };
        }),
      engines: engines.map((engine) => ({ engine, answers: used.filter((u) => u.engine === engine).length })).filter((e) => e.answers),
    },
  };
}
export type Benchmark = {
  joined: boolean;
  sector: string | null;
  board: (Board & { day: string; workspaces: number; answers: number }) | null;
  you: number | null;
  band: "top" | "upper" | "lower" | "bottom" | null;
};
/** Members see the board for their own industry and country. Everyone else sees how to join. */
export async function benchmark(ctx: Ctx): Promise<Benchmark> {
  const joined = Boolean(ctx.project.benchmark_opt_in);
  const sector = ctx.project.sector as string | null;
  if (!joined || !sector) return { joined: false, sector, board: null, you: null, band: null };
  const [[row], s] = await Promise.all([
    asService((tx) => tx`select day::text, workspaces, answers, payload from benchmarks where sector = ${sector} and country = ${ctx.project.country} order by day desc limit 1`),
    summary(ctx, { ...lastDays(28), branded: "no", country: ctx.project.country }),
  ]);
  const you = s.own?.now.mentionRate.value ?? null;
  const board = row ? { ...(row.payload as Board), day: row.day, workspaces: row.workspaces, answers: row.answers } : null;
  const q = board?.quartiles;
  return { joined, sector, board, you, band: !q || you === null ? null : you >= q.p75 ? "top" : you >= q.p50 ? "upper" : you >= q.p25 ? "lower" : "bottom" };
}
