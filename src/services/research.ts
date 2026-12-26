import { creditCost } from "@/lib/config";
import { keyWords } from "@/lib/content-score";
import { sha256 } from "@/lib/crypto";
import { db, json, type Row } from "@/lib/db";
import { domainOf } from "@/lib/domains";
import { notConnected, UserError } from "@/lib/errors";
import { findMentions } from "@/lib/extract";
import { addDays, isoDay } from "@/lib/format";
import { log } from "@/lib/log";
import { type Rate, rate } from "@/lib/metrics";
import { findPersonalData } from "@/lib/pii";
import { dataForSeoReady } from "@/providers/answers/dataforseo";
import {
  askVolumes,
  collectSearch,
  type Found,
  findQuestions,
  RESEARCH_ENGINES,
  type Research,
  type ResearchEngine,
  researchCost,
  searchWeb,
  sendSearches,
  volumeCost,
  webSearchCost,
} from "@/providers/research";
import { brandsOf } from "./analysis";
import { assertCanTrack, type Ctx, read, systemContext, write } from "./context";
import type { Filter } from "./measure";
import { paid, reserveSpend, settleSpend, withCredits } from "./quota";
import { liveProjects } from "./tracking";

const ready = () => {
  if (!dataForSeoReady()) throw notConnected("The AI search data service");
};
// ---------- look up any brand or topic ----------
export type Lookup = { find: string; by: "keyword" | "domain"; engine: ResearchEngine; country: string; fetchedAt: string; bought: boolean } & Research;
const CACHE_DAYS = 7;
export const ROWS = 50;
/** P21: what people ask that brings up a brand, a website or a topic. The same search is free for everyone for a week. */
/** Which of these questions the project already asks. */
export async function alreadyTracked(ctx: Ctx, questions: string[]): Promise<string[]> {
  const rows = await read(
    ctx,
    (tx) =>
      tx`select distinct lower(text) as q from prompts where project_id = ${ctx.projectId} and status <> 'archived' and persona_id is null and lower(text) = any(${questions.map((q) => q.toLowerCase())})`,
  );
  return rows.map((r) => r.q);
}
export async function researchTopic(ctx: Ctx, input: { find: string; engine?: string; country?: string }): Promise<Lookup> {
  const typed = input.find.replace(/\s+/g, " ").trim().slice(0, 120);
  if (typed.length < 2) throw new UserError("Enter a brand, a website or a topic.");
  const personal = findPersonalData(typed);
  if (personal) throw new UserError(`This looks like it contains ${personal}. Search for a brand, a website or a topic instead.`);
  const engine = (Object.keys(RESEARCH_ENGINES).includes(input.engine ?? "") ? input.engine : "chat_gpt") as ResearchEngine;
  const country = (input.country || ctx.project.country).toUpperCase();
  const domain = /^\S+\.\S+$/.test(typed) ? domainOf(typed) : null;
  const what = { find: domain ?? typed.toLowerCase(), by: domain ? ("domain" as const) : ("keyword" as const), engine, country };
  const key = `research:${sha256(Object.values(what).join("|"))}`;
  const [hit] = await db()`select payload, fetched_at from research_cache where key = ${key} and expires_at > now()`;
  if (hit) return { ...what, ...(hit.payload as Research), fetchedAt: hit.fetched_at.toISOString(), bought: false };
  ready();
  const found = await withCredits(ctx, "brand_research", () =>
    paid(ctx, { feature: "brand_research", provider: "dataforseo", estimateUsd: researchCost(ROWS) }, () => findQuestions({ ...what, language: ctx.project.language, limit: ROWS })),
  );
  await db()`insert into research_cache (key, payload, expires_at) values (${key}, ${json(db(), found)}, now() + make_interval(days => ${CACHE_DAYS}))
    on conflict (key) do update set payload = excluded.payload, fetched_at = now(), expires_at = excluded.expires_at`;
  return { ...what, ...found, fetchedAt: new Date().toISOString(), bought: true };
}
/** The brands and websites that turn up most in a set of researched questions. */
export function tally(r: Research): { brands: { name: string; questions: number }[]; sites: { domain: string; questions: number }[] } {
  const count = (pick: (q: Research["questions"][number]) => string[]) => {
    const n = new Map<string, number>();
    for (const q of r.questions) for (const v of new Set(pick(q))) if (v) n.set(v, (n.get(v) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 15);
  };
  return {
    brands: count((q) => q.brands).map(([name, questions]) => ({ name, questions })),
    sites: count((q) => q.sources.map((s) => s.domain)).map(([domain, questions]) => ({ domain, questions })),
  };
}

// ---------- how often a question is asked ----------
/** The short phrase inside a long question. Volumes exist for phrases, and rarely for a whole sentence. */
export const phraseOf = (question: string): string =>
  question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(
      /\b(?:what|which|where|who|how|when|why|is|are|was|do|does|did|can|could|should|would|will|i|me|my|we|our|you|your|the|a|an|to|of|it|that|there|please|recommend|suggest|tell|know|want|need|looking|find|get|buy|some|any|good|much|many|and|or|with|from|have|has|be)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 5)
    .join(" ");
export const DEMAND_BATCH = 300;
/** P20: a monthly estimate for each prompt, from the exact words first and then from its main phrase. */
export async function lookupDemand(ctx: Ctx, ids?: string[]): Promise<{ checked: number; found: number }> {
  ready();
  const rows = await read(
    ctx,
    (tx) =>
      tx`select id, text, country, language from prompts where project_id = ${ctx.projectId} and status in ('active','suggested') ${ids?.length ? tx`and id = any(${ids}::uuid[])` : tx`and (demand is null or demand_source is distinct from 'manual')`} order by demand nulls first, created_at limit ${DEMAND_BATCH}`,
  );
  if (!rows.length) return { checked: 0, found: 0 };
  const groups = new Map<string, Row[]>();
  for (const r of rows) groups.set(`${r.country}|${r.language}`, [...(groups.get(`${r.country}|${r.language}`) ?? []), r]);
  const found: { id: string; demand: number; source: string }[] = [];
  await withCredits(ctx, "demand_lookup", async () => {
    for (const [k, list] of groups) {
      const [country, language] = k.split("|");
      const phrases = [...new Set(list.flatMap((r) => [r.text.toLowerCase(), phraseOf(r.text)]).filter((p) => p.length > 2 && p.length <= 250))];
      const volumes = await paid(ctx, { feature: "demand", provider: "dataforseo", estimateUsd: volumeCost(phrases.length) }, () => askVolumes(phrases, country, language));
      for (const r of list) {
        const exact = volumes.get(r.text.toLowerCase());
        const phrase = phraseOf(r.text);
        const near = volumes.get(phrase);
        if (exact) found.push({ id: r.id, demand: exact, source: "exact" });
        else if (near) found.push({ id: r.id, demand: near, source: `phrase:${phrase}` });
      }
    }
  });
  if (found.length)
    await write(
      ctx,
      (tx) =>
        tx`update prompts p set demand = x.demand, demand_source = x.source from unnest(${found.map((f) => f.id)}::uuid[], ${found.map((f) => f.demand)}::int[], ${found.map((f) => f.source)}::text[]) as x(id, demand, source) where p.id = x.id and p.project_id = ${ctx.projectId}`,
    );
  return { checked: rows.length, found: found.length };
}
export const demandNote = (source: string | null): string =>
  source === "exact" ? "For this exact question" : source?.startsWith("phrase:") ? `For the phrase “${source.slice(7)}”` : source === "manual" ? "Typed in by your team" : "";

// ---------- mentions on forums, video and the web ----------
export const CHANNELS = { reddit: "Reddit", youtube: "YouTube", tiktok: "TikTok", web: "Other websites" } as const;
export type Channel = keyof typeof CHANNELS;
const SITE: Record<Channel, string> = { reddit: "site:reddit.com", youtube: "site:youtube.com", tiktok: "site:tiktok.com", web: "" };
const WEEKLY: Channel[] = ["reddit", "youtube", "tiktok"];
const RIVALS = 2;
const queryFor = (name: string, channel: Channel, own: string) => `"${name.replace(/"/g, "")}" ${SITE[channel] || `-site:${own}`}`.trim();
const monday = (day: string): string => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/** Saves pages that really name the brand. A search engine also returns near misses, and those are dropped. */
async function saveFound(at: { organisation_id: string; project_id: string }, brandId: string, channel: Channel, query: string, found: Found[]): Promise<number> {
  const brand = (await brandsOf(at.project_id)).find((b) => b.id === brandId);
  if (!brand) return 0;
  const real = found.filter((x) => findMentions(`${x.title}\n${x.snippet ?? ""}`, [brand]).mentions.length > 0);
  if (!real.length) return 0;
  const rows = await db()`insert into web_mentions ${db()(real.map((x) => ({ ...at, brand_id: brandId, channel, url: x.url, title: x.title, snippet: x.snippet, rank: x.rank, query })) as never)}
    on conflict (project_id, brand_id, url) do update set seen_on = current_date, rank = excluded.rank, title = excluded.title, snippet = excluded.snippet returning (xmax = 0) as fresh`;
  return rows.filter((r) => r.fresh).length;
}
/** Each week, looks for the brand and its two main competitors. Uses the cheap queue, so results land within the hour. */
export async function queueMentions(today = isoDay()): Promise<number> {
  if (!dataForSeoReady()) return 0;
  const week = monday(today);
  let made = 0;
  for (const id of await liveProjects()) {
    const [p] = await db()`select id, organisation_id, domain from projects where id = ${id}`;
    const brands = await db()`(select id, name, kind from brands where project_id = ${id} and kind = 'own' and status = 'active' limit 1)
      union all (select b.id, b.name, b.kind from brands b left join daily_metrics d on d.brand_id = b.id and d.day > current_date - 28 where b.project_id = ${id} and b.kind = 'competitor' and b.status = 'active' group by b.id order by coalesce(sum(d.mentions), 0) desc limit ${RIVALS})`;
    const rows = brands.flatMap((b) => WEEKLY.map((channel) => ({ organisation_id: p.organisation_id, project_id: id, brand_id: b.id, channel, query: queryFor(b.name, channel, p.domain), week })));
    if (rows.length) made += (await db()`insert into lookups ${db()(rows as never)} on conflict do nothing`).count;
  }
  return made;
}
export async function runLookups(): Promise<{ sent: number; done: number; mentions: number }> {
  const n = { sent: 0, done: 0, mentions: 0 };
  if (!dataForSeoReady()) return n;
  const waiting = await db()`select l.*, p.country, p.language from lookups l join projects p on p.id = l.project_id where l.status = 'queued' order by l.created_at limit 1000`;
  for (let i = 0; i < waiting.length; i += 100) {
    const batch = waiting.slice(i, i + 100);
    // Each row is booked against its own workspace, so one customer's cap cannot use another's money.
    const booked: { row: Row; booking: { id: number } }[] = [];
    for (const row of batch) {
      const booking = await reserveSpend({
        organisationId: row.organisation_id,
        projectId: row.project_id,
        feature: "web_mentions",
        provider: "dataforseo",
        kind: "extra",
        estimateUsd: webSearchCost("standard"),
        capUsd: (await systemContext(row.project_id)).access.plan.costCapUsd,
      });
      if (booking) booked.push({ row, booking });
      else await db()`update lookups set status = 'failed', error = 'Spending cap reached', finished_at = now() where id = ${row.id}`;
    }
    if (!booked.length) continue;
    try {
      const sent = await sendSearches(booked.map(({ row }) => ({ id: row.id, query: row.query, country: row.country, language: row.language })));
      for (const [k, s] of sent.entries()) {
        await settleSpend(booked[k].booking, s.costUsd);
        await db()`update lookups set status = ${s.taskId ? "sent" : "failed"}, task_id = ${s.taskId}, error = ${s.error} where id = ${s.id}`;
        if (s.taskId) n.sent++;
      }
    } catch (e) {
      for (const b of booked) await settleSpend(b.booking, 0, { failed: true });
      log("error", "lookups.send_failed", { reason: (e as Error).message });
      break;
    }
  }
  for (const l of await db()`select * from lookups where status = 'sent' order by created_at limit 1000`) {
    const r = await collectSearch(l.task_id).catch((e) => ({ state: "failed" as const, error: (e as Error).message }));
    if (r.state === "waiting") {
      await db()`update lookups set status = 'failed', error = 'No result in time', finished_at = now() where id = ${l.id} and created_at < now() - interval '2 days'`;
      continue;
    }
    if (r.state === "done") {
      n.mentions += await saveFound({ organisation_id: l.organisation_id, project_id: l.project_id }, l.brand_id, l.channel, l.query, r.found);
      n.done++;
    }
    await db()`update lookups set status = ${r.state}, error = ${r.state === "failed" ? r.error : null}, finished_at = now() where id = ${l.id}`;
  }
  return n;
}
/** Looks now, for one brand, on all four channels. */
export async function mentionsNow(ctx: Ctx, brandId: string): Promise<number> {
  ready();
  assertCanTrack(ctx);
  const [b] = await read(ctx, (tx) => tx`select id, name from brands where id = ${brandId} and project_id = ${ctx.projectId} and status = 'active'`);
  if (!b) throw new UserError("Choose a brand.");
  let fresh = 0;
  await withCredits(ctx, "web_mentions", async () => {
    for (const channel of Object.keys(CHANNELS) as Channel[]) {
      const query = queryFor(b.name, channel, ctx.project.domain);
      const found = await paid(ctx, { feature: "web_mentions", provider: "dataforseo", estimateUsd: webSearchCost("live") }, () => searchWeb(query, ctx.project.country, ctx.project.language));
      fresh += await saveFound({ organisation_id: ctx.organisationId, project_id: ctx.projectId }, b.id, channel, query, found);
    }
  });
  return fresh;
}
export const webMentions = (ctx: Ctx, f: Pick<Filter, "from" | "to">, o: { channel?: string; brand?: string } = {}) =>
  read(
    ctx,
    (
      tx,
    ) => tx`select w.*, b.name as brand, b.kind as brand_kind, exists (select 1 from citations c where c.project_id = w.project_id and c.url = w.url and c.answered_on > current_date - 90) as used_by_ai
      from web_mentions w join brands b on b.id = w.brand_id where w.project_id = ${ctx.projectId} and w.seen_on >= ${f.from} and w.first_seen <= ${f.to}
      ${o.channel ? tx`and w.channel = ${o.channel}` : tx``} ${o.brand ? tx`and w.brand_id::text = ${o.brand}` : tx``} order by used_by_ai desc, w.first_seen desc, w.rank limit 200`,
  );

/** P68: forum and video pages that Google ranks for tracked questions, and whether the preview names you. */
export type RankedThread = { url: string; title: string; snippet: string | null; channel: string; rank: number; prompts: string[]; own: boolean; rivals: string[]; cited: boolean; last: string };
export const rankedThreads = async (ctx: Ctx, f: Pick<Filter, "from" | "to">, o: { channel?: string; missing?: boolean } = {}): Promise<RankedThread[]> =>
  (await read(
    ctx,
    (
      tx,
    ) => tx`select t.url, (array_agg(t.title order by t.seen_on desc))[1] as title, (array_agg(t.snippet order by t.seen_on desc))[1] as snippet, min(t.channel) as channel, min(t.rank)::int as rank,
        array_agg(distinct p.text) as prompts, bool_or(t.own_named) as own, bool_or(t.cited) as cited, max(t.seen_on)::text as last,
        coalesce((select array_agg(distinct r) from ranked_threads x, unnest(x.rivals) r where x.project_id = ${ctx.projectId} and x.url = t.url), '{}') as rivals
      from ranked_threads t join prompts p on p.id = t.prompt_id where t.project_id = ${ctx.projectId} and t.seen_on between ${f.from} and ${f.to} ${o.channel ? tx`and t.channel = ${o.channel}` : tx``}
      group by t.url ${o.missing ? tx`having not bool_or(t.own_named)` : tx``} order by count(distinct t.prompt_id) desc, min(t.rank) limit 100`,
  )) as unknown as RankedThread[];

// ---------- the searches assistants run ----------
export type SubQuery = { query: string; times: number; prompts: string[]; engines: string[]; state: "yes" | "partly" | "no" | "unknown"; page: { url: string; title: string } | null; linked: Rate };
/** P24: each search an assistant ran, whether one of your pages covers its words, and how often you were linked when it ran. */
export async function subQueries(ctx: Ctx, f: Pick<Filter, "from" | "to">, limit = 100): Promise<{ rows: SubQuery[]; pages: number }> {
  const [found, pages] = await read(ctx, async (tx) => [
    await tx`select f.query, sum(f.times)::int as times, array_agg(distinct p.text) as prompts, array_agg(distinct f.engine) as engines,
        count(distinct a.id) filter (where a.own_cited)::int as linked, count(distinct a.id)::int as answers
      from fanout_queries f join prompts p on p.id = f.prompt_id left join answers a on a.prompt_id = f.prompt_id and a.engine = f.engine and a.answered_on = f.seen_on
      where f.project_id = ${ctx.projectId} and f.seen_on between ${f.from} and ${f.to} group by f.query order by count(distinct f.prompt_id) desc, sum(f.times) desc, f.query limit ${limit}`,
    await tx`select url, title, gist from audit_pages where project_id = ${ctx.projectId} and gist <> '' and status_code = 200
      and audit_id = (select id from audits where project_id = ${ctx.projectId} and kind = 'site' and status = 'done' order by created_at desc limit 1)`,
  ]);
  const sets = pages.map((p) => ({ url: p.url as string, title: (p.title || p.url) as string, words: new Set(keyWords(p.gist)), head: new Set(keyWords(p.title ?? "")) }));
  const ownWords = new Set(keyWords(ctx.project.name));
  return {
    pages: pages.length,
    rows: found.map((r) => {
      const want = keyWords(r.query).filter((w) => !ownWords.has(w) && !/^\d{4}$/.test(w));
      let best = { share: 0, head: 0, page: null as SubQuery["page"] };
      for (const s of sets) {
        const share = want.length ? want.filter((w) => s.words.has(w)).length / want.length : 0;
        const head = want.filter((w) => s.head.has(w)).length;
        if (share > best.share || (share === best.share && head > best.head)) best = { share, head, page: { url: s.url, title: s.title } };
      }
      const state = !sets.length || !want.length ? "unknown" : best.share >= 0.8 ? "yes" : best.share >= 0.5 ? "partly" : "no";
      return { query: r.query, times: r.times, prompts: r.prompts, engines: r.engines, state, page: state === "no" || state === "unknown" ? null : best.page, linked: rate(r.linked, r.answers) };
    }),
  };
}

// ---------- search and web beside AI ----------
export type Week = { week: string; mentionRate: number | null; branded: number | null; other: number | null; mentions: number };
/** P30: weekly searches, new web mentions and AI mention rate on one time line. They are shown together and never blended. */
export async function besideSearch(ctx: Ctx, f: Pick<Filter, "from" | "to">): Promise<{ weeks: Week[]; topQueries: Row[]; hasSearch: boolean }> {
  const own = (await brandsOf(ctx.projectId)).find((b) => b.kind === "own");
  // "fernbrook" from fernbrook.co.uk is a search for the brand too.
  const stem = (ctx.project.domain as string).split(".")[0].replace(/-/g, " ");
  const names = [own?.name ?? ctx.project.name, ...(own?.aliases ?? []), ...(stem.length > 3 ? [stem] : [])].map((n) => n.toLowerCase());
  return read(ctx, async (tx) => {
    const branded = tx`exists (select 1 from unnest(${names}::text[]) n where position(n in lower(query)) > 0 or position(replace(n, ' ', '') in replace(lower(query), ' ', '')) > 0)`;
    const rows = await tx`with w as (select generate_series(date_trunc('week', ${f.from}::date), date_trunc('week', ${f.to}::date), '7 days')::date as week),
      m as (select date_trunc('week', d.day)::date as week, sum(d.mentions)::float / nullif(sum(d.valid_answers), 0) as rate from daily_metrics d join brands b on b.id = d.brand_id and b.kind = 'own' where d.project_id = ${ctx.projectId} and d.day between ${f.from} and ${f.to} group by 1),
      s as (select date_trunc('week', day)::date as week, sum(impressions) filter (where ${branded})::int as branded, sum(impressions) filter (where not ${branded})::int as other from search_daily where project_id = ${ctx.projectId} and day between ${f.from} and ${f.to} group by 1),
      x as (select date_trunc('week', w.first_seen)::date as week, count(*)::int as n from web_mentions w join brands b on b.id = w.brand_id and b.kind = 'own' where w.project_id = ${ctx.projectId} group by 1)
      select w.week::text, m.rate, s.branded, s.other, coalesce(x.n, 0) as mentions from w left join m using (week) left join s using (week) left join x using (week) order by 1`;
    const topQueries =
      await tx`select query, sum(clicks)::int as clicks, sum(impressions)::int as impressions, ${branded} as branded from search_daily where project_id = ${ctx.projectId} and day between ${f.from} and ${f.to} group by query order by 3 desc limit 25`;
    const hasSearch = rows.some((r) => r.branded !== null || r.other !== null);
    return {
      hasSearch,
      topQueries: [...topQueries],
      weeks: rows.map((r) => ({ week: r.week, mentionRate: r.rate, branded: hasSearch ? (r.branded ?? 0) : null, other: hasSearch ? (r.other ?? 0) : null, mentions: r.mentions })),
    };
  });
}
export const researchCredits = () => creditCost("brand_research");
