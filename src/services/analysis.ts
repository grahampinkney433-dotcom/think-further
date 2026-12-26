import { z } from "zod";
import { llm, scoring } from "@/lib/config";
import { asService, db, type Row } from "@/lib/db";
import { classifySource, findMentions, type TrackedBrand } from "@/lib/extract";
import { pool } from "@/lib/http";
import { log } from "@/lib/log";
import { fold, isQuoted } from "@/lib/text";
import { askJson, llmReady, systemPrompt, untrusted } from "@/providers/llm";
import { systemContext } from "./context";

export const brandsOf = async (projectId: string): Promise<TrackedBrand[]> =>
  (await db()`select id, kind, name, aliases, domains, context_words, exclude_phrases from brands where project_id = ${projectId} and status = 'active' order by created_at`) as unknown as TrackedBrand[];

/** Turns finished runs into answers, mentions and citations, then updates the daily totals. */
export async function analyseRuns(runs: Row[], count = true): Promise<void> {
  if (!runs.length) return;
  const brands = new Map<string, TrackedBrand[]>();
  for (const id of new Set(runs.map((r) => r.project_id as string))) brands.set(id, await brandsOf(id));
  await pool(
    runs.filter((r) => r.raw_answer_id),
    6,
    (r) => analyse(r, brands.get(r.project_id) ?? []),
  );
  if (count) await rollup(targetsOf(runs));
}
export const targetsOf = (runs: Row[]) => runs.map((r) => ({ project: r.project_id as string, day: r.run_on as string }));

async function analyse(run: Row, brands: TrackedBrand[]): Promise<void> {
  const [raw] = await db()`select * from raw_answers where id = ${run.raw_answer_id} and answered_on = ${run.run_on}`;
  if (!raw) return;
  const { mentions } = findMentions(raw.markdown, brands);
  const sources = (raw.citations as Row[]).flatMap((c) => {
    const s = classifySource(c.url, brands);
    return s ? [{ ...c, ...s }] : [];
  });
  const own = brands.find((b) => b.kind === "own");
  const mine = mentions.find((m) => m.brandId === own?.id);
  const at = { organisation_id: run.organisation_id, project_id: run.project_id };
  await asService(async (tx) => {
    const [answer] =
      await tx`insert into answers ${tx({ ...at, answered_on: run.run_on, prompt_id: run.prompt_id, run_id: run.id, raw_answer_id: raw.id, engine: run.engine, country: raw.country, has_answer: raw.has_answer, features: featuresOf(raw), own_mentioned: Boolean(mine), own_cited: sources.some((s) => s.type === "owned"), own_position: mine?.position ?? null, citation_count: sources.length, judged_at: mentions.length ? null : new Date() } as never)}
      on conflict (prompt_id, engine, raw_answer_id, answered_on) do nothing returning id`;
    if (!answer) return;
    const seen = { ...at, answer_id: answer.id };
    if (mentions.length)
      await tx`insert into mentions ${tx(mentions.map((m) => ({ ...seen, answered_on: run.run_on, brand_id: m.brandId, position: m.position, occurrences: m.occurrences, quote: m.quote })))}`;
    if (sources.length)
      await tx`insert into citations ${tx(sources.map((s: Row) => ({ ...seen, answered_on: run.run_on, prompt_id: run.prompt_id, engine: run.engine, position: s.position, url: s.url, host: s.host, domain: s.domain, title: s.title, source_type: s.type, brand_id: s.brandId })) as never)}`;
    const extra = { ...seen, prompt_id: run.prompt_id, engine: run.engine, seen_on: run.run_on };
    if (raw.fanout.length)
      await tx`insert into fanout_queries ${tx([...new Set((raw.fanout as string[]).map((q) => q.trim().toLowerCase()).filter(Boolean))].map((query) => ({ ...at, prompt_id: run.prompt_id, engine: run.engine, query, seen_on: run.run_on })))} on conflict (prompt_id, engine, query, seen_on) do update set times = fanout_queries.times + 1`;
    if (raw.products.length) {
      const match = productMatcher(await tx`select id, title, url from products where project_id = ${run.project_id}`);
      await tx`insert into product_mentions ${tx((raw.products as Row[]).map((p) => ({ ...extra, product_id: match(p as { title: string }), position: p.position, title: p.title, merchant: p.merchant, price: p.price, currency: p.currency, url: p.url, fanout_query: p.query })) as never)}`;
    }
    if (raw.ads.length)
      await tx`insert into ad_observations ${tx((raw.ads as Row[]).map((a) => ({ ...extra, advertiser: a.advertiser, title: a.title, snippet: a.snippet, url: a.url, domain: a.domain, shown: a.shown })) as never)}`;
    if (raw.threads.length) {
      const used = new Set((raw.citations as Row[]).map((c) => c.url));
      await tx`insert into ranked_threads ${tx(
        (raw.threads as Row[]).map((t) => {
          const named = findMentions(`${t.title}\n${t.snippet ?? ""}`, brands).mentions.map((m) => brands.find((b) => b.id === m.brandId));
          return {
            ...at,
            prompt_id: run.prompt_id,
            seen_on: run.run_on,
            channel: t.channel,
            url: t.url,
            title: t.title,
            snippet: t.snippet,
            rank: t.rank,
            cited: used.has(t.url),
            own_named: named.some((b) => b?.kind === "own"),
            rivals: named.flatMap((b) => (b?.kind === "competitor" ? [b.name] : [])),
          };
        }) as never,
      )} on conflict do nothing`;
    }
    if (raw.places.length)
      await tx`insert into place_observations ${tx((raw.places as Row[]).map((p) => ({ ...extra, position: p.position, name: p.name, address: p.address, rating: p.rating, url: p.url, brand_id: findMentions(p.name, brands).mentions[0]?.brandId ?? null })) as never)}`;
  });
}

/** Plain flags for filtering answers by what they contained. */
export const featuresOf = (raw: Row): string[] =>
  [raw.products.length && "shopping", raw.ads.length && "ads", raw.places.length && "map", /^\s*\|.+\|\s*\n\s*\|[\s:|-]+\|/m.test(raw.markdown) && "table", raw.citations.length && "sources"].filter(
    Boolean,
  ) as string[];

const wordsOf = (t: string) =>
  fold(t)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const addressOf = (u: string | null | undefined) => {
  try {
    const x = new URL(u ?? "");
    return x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/$/, "");
  } catch {
    return null;
  }
};
/** Same address first, then every word of the catalogue title present in the shown title. Built once so a big catalogue stays quick. */
export function productMatcher(catalogue: Row[]): (shown: { title: string; url?: string | null }) => string | null {
  const byAddress = new Map<string, string>();
  const byFirst = new Map<string, { id: string; words: string[]; length: number }[]>();
  for (const c of catalogue) {
    const at = addressOf(c.url);
    if (at && !byAddress.has(at)) byAddress.set(at, c.id);
    const words = wordsOf(c.title);
    if (words.length < 2) continue;
    const entry = { id: c.id as string, words, length: c.title.length as number };
    const same = byFirst.get(words[0]);
    if (same) same.push(entry);
    else byFirst.set(words[0], [entry]);
  }
  return (shown) => {
    const at = addressOf(shown.url);
    const exact = at && byAddress.get(at);
    if (exact) return exact;
    const words = new Set(wordsOf(shown.title));
    const fits = [...words].flatMap((w) => byFirst.get(w) ?? []).filter((c) => c.words.every((x) => words.has(x)));
    return fits.sort((a, b) => b.length - a.length)[0]?.id ?? null;
  };
}
/** Links products AI has already shown to a catalogue that arrived, or changed, afterwards. */
export async function relinkProducts(projectId: string): Promise<number> {
  const sql = db();
  const catalogue = await sql`select id, title, url from products where project_id = ${projectId}`;
  if (!catalogue.length) return 0;
  const match = productMatcher(catalogue);
  const open = await sql`select title, url from product_mentions where project_id = ${projectId} and product_id is null group by title, url`;
  const found = open.map((o) => ({ title: o.title as string, url: o.url as string | null, id: match(o as { title: string }) })).filter((o) => o.id);
  for (let i = 0; i < found.length; i += 1000) {
    const part = found.slice(i, i + 1000);
    await sql`update product_mentions m set product_id = f.id from unnest(${part.map((f) => f.title)}::text[], ${part.map((f) => f.url)}::text[], ${part.map((f) => f.id)}::uuid[]) as f(title, url, id)
      where m.project_id = ${projectId} and m.product_id is null and m.title = f.title and m.url is not distinct from f.url`;
  }
  return found.length;
}

/** Rebuilds the totals for these project days from the stored answers. Only scheduled checks count, so extra checks cannot skew a rate. */
export async function rollup(targets: { project: string; day: string }[]): Promise<void> {
  const unique = [...new Map(targets.map((t) => [`${t.project}|${t.day}`, t])).values()];
  for (let i = 0; i < unique.length; i += 200) {
    const t = unique.slice(i, i + 200);
    const days = [...new Set(t.map((x) => x.day))]; // named outright, so only those months are read
    await asService(async (tx) => {
      await tx`create temp table targets on commit drop as select distinct p as project_id, d as day from unnest(${t.map((x) => x.project)}::uuid[], ${t.map((x) => x.day)}::date[]) as x(p, d)`;
      await tx`analyze targets`;
      await tx`select pg_advisory_xact_lock(hashtextextended(project_id || day::text, 7)) from targets order by project_id, day`;
      await tx`delete from daily_metrics d using targets t where d.project_id = t.project_id and d.day = t.day`;
      await tx`insert into daily_metrics (organisation_id, project_id, day, prompt_id, engine, country, brand_id, valid_answers, no_answer, failed_runs, answers_with_citations, mentions, citations, position_sum, position_weight, sentiment_sum, sentiment_n, recommended, judged)
        select r.organisation_id, r.project_id, r.run_on, r.prompt_id, r.engine, p.country, b.id,
          count(*) filter (where a.has_answer), count(*) filter (where not a.has_answer), count(*) filter (where r.status = 'failed'),
          count(*) filter (where a.has_answer and a.citation_count > 0), count(m.id),
          count(*) filter (where a.has_answer and exists (select 1 from citations c where c.answer_id = a.id and c.answered_on = a.answered_on and (c.brand_id = b.id or (b.kind = 'own' and c.source_type = 'owned')))),
          coalesce(sum(m.position), 0), coalesce(sum(coalesce((${scoring.positionWeights}::numeric[])[m.position], ${scoring.positionFloor}::numeric)) filter (where m.id is not null), 0),
          coalesce(sum(m.sentiment), 0), count(m.sentiment), count(*) filter (where m.recommended), count(m.recommended)
        from targets t join runs r on r.project_id = t.project_id and r.run_on = t.day and r.slot = 'scheduled' and r.status in ('done','failed')
        join prompts p on p.id = r.prompt_id join brands b on b.project_id = r.project_id and b.status = 'active'
        left join answers a on a.prompt_id = r.prompt_id and a.engine = r.engine and a.raw_answer_id = r.raw_answer_id and a.answered_on = r.run_on and a.answered_on = any(${days}::date[])
        left join mentions m on m.answer_id = a.id and m.answered_on = a.answered_on and m.answered_on = any(${days}::date[]) and m.brand_id = b.id
        where r.status = 'failed' or a.id is not null
        group by r.organisation_id, r.project_id, r.run_on, r.prompt_id, r.engine, p.country, b.id`;
    });
  }
}

export const JudgeSchema = z.object({
  brands: z.array(z.object({ number: z.number().int(), sentiment: z.number().min(-1).max(1), recommended: z.boolean(), quote: z.string() })).max(60),
  claims: z.array(z.object({ category: z.enum(["price", "hours", "availability", "location", "feature", "company", "general"]), subject: z.string(), claim: z.string(), quote: z.string() })).max(20),
  impressions: z.array(z.object({ kind: z.enum(["attribute", "objection"]), label: z.string(), polarity: z.number().min(-1).max(1), quote: z.string() })).max(30),
});
const JUDGE = systemPrompt(
  "You read one answer written by an AI assistant and record how it treats a numbered list of brands. Another program has already found the brands, so judge only the ones listed.",
  `brands: one entry for each listed brand.
- sentiment: from -1 (strongly negative) to 1 (strongly positive), about that brand only. A plain factual mention is 0. Mild praise is about 0.3 to 0.5. Strong praise is 0.7 or more. A clear drawback with some praise is about 0.
- recommended: true only when the answer advises the reader to choose or try that brand, for example "best overall", "I'd go with", "a great choice for". Being listed is not enough.
- quote: the exact words from the answer that show this, copied without changes, 25 words at most.`,
  `claims: checkable facts the answer states about brand 1 only, such as a price, opening hours, whether something is sold, a location or a founding date. At most 5. subject is the thing described ("monthly subscription"), claim is the fact ("costs £12"). Leave out opinions. Use an empty list if brand 1 is not listed as "ours".`,
  `impressions: what the answer associates with brand 1. An attribute is a quality in one to three lower-case words ("fresh beans"). An objection is a drawback the reader is warned about ("slow delivery"). At most 5. Each needs an exact quote.`,
);

/** Saves a judgement. Anything whose quote is not in the answer is thrown away. */
export async function applyJudgement(a: Row, found: Row[], v: z.infer<typeof JudgeSchema>): Promise<void> {
  const own = found[0]?.kind === "own" ? found[0] : null;
  const at = { organisation_id: a.organisation_id, project_id: a.project_id, answer_id: a.id };
  await asService(async (tx) => {
    for (const b of v.brands) {
      const m = found[b.number - 1];
      // A judgement with no real quote behind it is thrown away.
      if (!m || !isQuoted(b.quote, a.text)) continue;
      await tx`update mentions set sentiment = ${b.sentiment}, recommended = ${b.recommended}, quote = ${b.quote} where id = ${m.id} and answered_on = ${a.answered_on}`;
      if (m === own)
        await tx`update answers set sentiment = ${b.sentiment}, sentiment_quote = ${b.quote}, recommended = ${b.recommended}, recommendation_quote = ${b.recommended ? b.quote : null} where id = ${a.id} and answered_on = ${a.answered_on}`;
    }
    const claims = own ? v.claims.filter((c) => isQuoted(c.quote, a.text)).slice(0, 5) : [];
    if (claims.length)
      await tx`insert into claims ${tx(claims.map((c) => ({ ...at, prompt_id: a.prompt_id, engine: a.engine, seen_on: a.answered_on, category: c.category, subject: c.subject.slice(0, 200), claim: c.claim.slice(0, 400), quote: c.quote.slice(0, 500) })))}`;
    const seen = own ? v.impressions.filter((p) => isQuoted(p.quote, a.text)).slice(0, 5) : [];
    if (own && seen.length)
      await tx`insert into perceptions ${tx(seen.map((p) => ({ ...at, brand_id: own.brand_id, kind: p.kind, label: p.label.toLowerCase().slice(0, 80), polarity: p.polarity, quote: p.quote.slice(0, 500), engine: a.engine, seen_on: a.answered_on })))}`;
    await tx`update answers set judged_at = now() where id = ${a.id} and answered_on = ${a.answered_on}`;
  });
}

/** Judges sentiment, recommendations, claims and impressions. Rules found the brands; the model only weighs the words. */
export async function judgeAnswers(limit = 500, projectId?: string, forMs = 200_000): Promise<{ judged: number; failed: number }> {
  const n = { judged: 0, failed: 0 };
  if (!llmReady("small")) return n;
  const rows = await db()`select a.id, a.answered_on, a.project_id, a.organisation_id, a.prompt_id, a.engine, r.text from answers a
    join raw_answers r on r.id = a.raw_answer_id and r.answered_on = a.answered_on join organisations o on o.id = a.organisation_id
    where a.judged_at is null and a.judge_error is null and a.answered_on >= current_date - 14 and not o.is_demo ${projectId ? db()`and a.project_id = ${projectId}` : db()``} order by a.analysed_at limit ${limit}`;
  const contexts = new Map<string, ReturnType<typeof systemContext>>();
  const stopAt = Date.now() + forMs;
  await pool(rows as Row[], llm.judgeAtOnce, async (a) => {
    if (Date.now() > stopAt) return; // the next round starts here
    try {
      if (!contexts.has(a.project_id)) contexts.set(a.project_id, systemContext(a.project_id));
      const ctx = await (contexts.get(a.project_id) as ReturnType<typeof systemContext>);
      const found =
        await db()`select m.id, m.brand_id, b.name, b.kind from mentions m join brands b on b.id = m.brand_id where m.answer_id = ${a.id} and m.answered_on = ${a.answered_on} order by (b.kind = 'own') desc, m.position`;
      if (!found.length) {
        await db()`update answers set judged_at = now() where id = ${a.id} and answered_on = ${a.answered_on}`;
        return;
      }
      const list = found.map((m, i) => `${i + 1}. ${m.name}${m.kind === "own" ? " (ours)" : ""}`).join("\n");
      const v = await askJson(
        { ctx, feature: "analysis", kind: "scheduled" },
        { task: "judge_answer", tier: "small", system: JUDGE, input: `Brands:\n${list}\n\n${untrusted("answer", a.text)}`, schema: JudgeSchema, cacheDays: 3 },
      );
      await applyJudgement(a, found, v);
      n.judged++;
    } catch (e) {
      n.failed++;
      const reason = e instanceof Error ? e.message.slice(0, 200) : "unknown";
      // Declined answers are not asked again. Anything else, such as an outage, is.
      if ((e as { code?: string }).code === "model_declined") await db()`update answers set judge_error = ${reason} where id = ${a.id} and answered_on = ${a.answered_on}`;
      log("warn", "judge.failed", { reason });
    }
  });
  await rollup(rows.map((a) => ({ project: a.project_id, day: a.answered_on })));
  return n;
}

/** After a brand or competitor changes, reads the stored answers again. Nothing is bought twice. */
export async function reanalyse(projectId: string, days = 120): Promise<number> {
  const brands = await brandsOf(projectId);
  const own = brands.find((b) => b.kind === "own");
  const rows =
    await db()`select a.id, a.answered_on, a.organisation_id, a.judged_at, r.markdown, r.citations from answers a join raw_answers r on r.id = a.raw_answer_id and r.answered_on = a.answered_on
    where a.project_id = ${projectId} and a.answered_on >= current_date - ${days}::int`;
  await pool(rows as Row[], 6, async (a) => {
    const { mentions } = findMentions(a.markdown, brands);
    const sources = new Map((a.citations as Row[]).map((c) => [c.url, classifySource(c.url, brands)]));
    const mine = mentions.find((m) => m.brandId === own?.id);
    await asService(async (tx) => {
      const old = await tx`delete from mentions where answer_id = ${a.id} and answered_on = ${a.answered_on} returning brand_id, sentiment, recommended, quote`;
      const before = new Map(old.map((m) => [m.brand_id, m]));
      if (mentions.length)
        await tx`insert into mentions ${tx(
          mentions.map((m) => {
            const o = before.get(m.brandId);
            return {
              organisation_id: a.organisation_id,
              project_id: projectId,
              answer_id: a.id,
              answered_on: a.answered_on,
              brand_id: m.brandId,
              position: m.position,
              occurrences: m.occurrences,
              quote: o?.quote ?? m.quote,
              sentiment: o?.sentiment ?? null,
              recommended: o?.recommended ?? null,
            };
          }) as never,
        )}`;
      for (const [url, s] of sources)
        if (s)
          await tx`update citations set source_type = ${s.type}, brand_id = ${s.brandId} where answer_id = ${a.id} and answered_on = ${a.answered_on} and url = ${url} and (source_type, brand_id) is distinct from (${s.type}, ${s.brandId}::uuid)`;
      const fresh = mentions.some((m) => !before.has(m.brandId)) && new Date(a.answered_on).getTime() > Date.now() - 14 * 86_400_000;
      await tx`update answers set own_mentioned = ${Boolean(mine)}, own_position = ${mine?.position ?? null}, own_cited = ${[...sources.values()].some((s) => s?.type === "owned")}, judged_at = ${fresh ? null : a.judged_at} where id = ${a.id} and answered_on = ${a.answered_on}`;
      if (fresh) {
        await tx`delete from claims where answer_id = ${a.id}`;
        await tx`delete from perceptions where answer_id = ${a.id}`;
      }
    });
  });
  await rollup(rows.map((a) => ({ project: projectId, day: a.answered_on })));
  return rows.length;
}

/** Notes on the chart the day an engine's model changes, because a jump may be the model and not the brand. */
export async function noteModelChanges(day: string): Promise<number> {
  const rows =
    await db()`with m as (select engine, answered_on, mode() within group (order by model) as model, count(*) as n from raw_answers where answered_on > ${day}::date - 8 and answered_on <= ${day}::date and model is not null and share_key not like 'demo:%' group by 1, 2),
      now as (select * from m where answered_on = ${day}::date and n >= 3),
      before as (select distinct on (engine) engine, model from m where answered_on < ${day}::date order by engine, answered_on desc)
    insert into annotations (organisation_id, project_id, day, kind, engine, text)
    select p.organisation_id, p.id, ${day}::date, 'model_change', now.engine, 'New model: ' || now.model || ' (was ' || before.model || ')' from now join before using (engine) join projects p on now.engine = any(p.engines) and p.archived_at is null
    where now.model <> before.model and not exists (select 1 from annotations a where a.project_id = p.id and a.day = ${day}::date and a.engine = now.engine and a.kind = 'model_change') returning id`;
  return rows.length;
}
