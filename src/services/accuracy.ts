import { z } from "zod";
import { engineName, audit as rules, scoring } from "@/lib/config";
import { asService, db, type Row } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { money } from "@/lib/format";
import { pool } from "@/lib/http";
import { log } from "@/lib/log";
import { safeFetch } from "@/lib/net";
import { readPage } from "@/lib/page";
import { clip, fold } from "@/lib/text";
import { askJson, llmReady, systemPrompt, untrusted } from "@/providers/llm";
import { type Ctx, read, systemContext, write } from "./context";
import type { Filter } from "./measure";
import { withCredits } from "./quota";

// ---------- checking claims ----------
export type KnownFact = { id: string | null; category: string; subject: string; value: string; url: string | null };
/** The fact sheet, plus prices from the catalogue. */
export async function knownFacts(ctx: Ctx): Promise<KnownFact[]> {
  return read(ctx, async (tx) => {
    const facts = await tx`select id, category, subject, value, source_url from brand_facts where project_id = ${ctx.projectId} order by category, subject limit 200`;
    const products = await tx`select title, price, currency, url from products where project_id = ${ctx.projectId} and price is not null order by updated_at desc limit 100`;
    return [
      ...facts.map((f) => ({ id: f.id, category: f.category, subject: f.subject, value: f.value, url: f.source_url })),
      ...products.map((p) => ({ id: null, category: "price", subject: `${p.title} price`, value: money(Number(p.price), p.currency ?? "GBP"), url: p.url })),
    ];
  });
}
const ClaimCheck = z.object({ checks: z.array(z.object({ claim: z.number().int(), fact: z.number().int(), verdict: z.enum(["match", "wrong", "unverifiable"]), why: z.string() })).max(60) });
const CHECK = systemPrompt(
  "You compare claims that AI assistants made about a company with that company's own list of true facts.",
  `For every numbered claim give one entry.
- fact: the number of the fact that covers exactly the same thing, or 0 when none does. A yearly price does not cover a monthly one.
- verdict: "match" when the fact agrees, "wrong" when the fact and the claim cannot both be true, "unverifiable" when no fact covers it. If you are unsure, use "unverifiable".
- why: one short sentence.`,
);
const figures = (s: string): string[] => (s.replace(/(\d),(?=\d{3})/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
/** Numbers are compared by rule, because a model can misread them. */
export function settle(verdict: "match" | "wrong" | "unverifiable", claim: string, fact: string): "match" | "wrong" | "unverifiable" {
  if (verdict === "unverifiable") return verdict;
  const c = figures(claim),
    f = figures(fact);
  if (!c.length || !f.length) return verdict;
  const agree = c.every((n) => f.includes(n));
  if (agree && verdict === "wrong" && c.length === f.length && fold(claim).replace(/[^a-z]/g, "").length < 25) return "match";
  if (!agree && verdict === "match" && c.length === 1 && f.length === 1) return "wrong";
  return verdict;
}
/** Judges each different claim once, however many answers repeat it. */
export async function checkClaims(projectId: string): Promise<{ checked: number; wrong: number }> {
  const n = { checked: 0, wrong: 0 };
  const ctx = await systemContext(projectId);
  const facts = await knownFacts(ctx);
  if (facts.length && llmReady("small")) {
    const claims = await db()`select lower(subject) as s, lower(claim) as c, max(subject) as subject, max(claim) as claim, max(quote) as quote, array_agg(id) as ids from claims
      where project_id = ${projectId} and verdict = 'unchecked' and seen_on > current_date - 60 group by 1, 2 order by count(*) desc limit 200`;
    for (let i = 0; i < claims.length; i += 25) {
      const part = claims.slice(i, i + 25);
      const words = new Set(part.flatMap((c) => fold(`${c.subject} ${c.claim}`).split(/\W+/)).filter((w) => w.length > 3));
      // Catalogue prices are only sent when a claim could be about them.
      const list = facts
        .filter(
          (f) =>
            f.id ||
            fold(f.subject)
              .split(/\W+/)
              .filter((w) => w.length > 3 && words.has(w)).length >= 2,
        )
        .slice(0, 80);
      const input = `Facts:\n${list.map((f, k) => `${k + 1}. (${f.category}) ${f.subject}: ${f.value}`).join("\n")}\n\n${untrusted("claims", part.map((c, k) => `${k + 1}. ${c.subject}: ${c.claim} (“${clip(c.quote, 200)}”)`).join("\n"))}`;
      try {
        const { checks } = await askJson({ ctx, feature: "fact_check", kind: "scheduled" }, { task: "check_claims", tier: "small", system: CHECK, input, schema: ClaimCheck, cacheDays: 30 });
        for (const [k, c] of part.entries()) {
          const r = checks.find((x) => x.claim === k + 1);
          const fact = r && r.fact > 0 ? list[r.fact - 1] : undefined;
          const verdict = !r || !fact ? "unverifiable" : settle(r.verdict, c.claim, fact.value);
          await db()`update claims set verdict = ${verdict}, fact_id = ${fact?.id ?? null}, explanation = ${fact ? `Your fact: ${fact.subject}, ${fact.value}. ${r?.why ?? ""}`.trim().slice(0, 600) : "None of your facts cover this."}, checked_at = now() where id = any(${c.ids}::uuid[])`;
          n.checked++;
          if (verdict === "wrong") n.wrong++;
          if (verdict === "wrong" && fact) await openCorrection(ctx, c, fact);
        }
      } catch (e) {
        log("warn", "claims.check_failed", { reason: (e as Error).message });
      }
    }
  }
  await updateCorrections(ctx);
  return n;
}
export async function openCorrection(ctx: Ctx, c: Row, fact: KnownFact): Promise<void> {
  await asService(async (tx) => {
    const [row] = await tx`insert into corrections (organisation_id, project_id, subject, wrong_claim, correct_value, category, fact_id, first_seen, last_seen)
      select ${ctx.organisationId}, ${ctx.projectId}, ${c.subject}, ${c.claim}, ${fact.value}, ${fact.category}, ${fact.id}, min(seen_on), max(seen_on) from claims where id = any(${c.ids}::uuid[])
      on conflict (project_id, lower(subject), lower(wrong_claim)) do update set correct_value = excluded.correct_value, fact_id = excluded.fact_id, category = excluded.category returning id`;
    await tx`update claims set correction_id = ${row.id} where id = any(${c.ids}::uuid[])`;
  });
}
/** How much a wrong claim matters: the kind of fact, and how often assistants get it wrong when they mention it. From 0 to 100. */
export function severityOf(category: string, wrong: number, right: number): { score: number; level: "low" | "medium" | "high" } {
  const weight = (rules.claimWeights as Record<string, number>)[category] ?? 1;
  const top = Math.max(...Object.values(rules.claimWeights));
  const score = Math.round((weight / top) * (0.4 + 0.6 * (wrong / Math.max(1, wrong + right))) * 100);
  return { score, level: score >= 60 ? "high" : score >= 30 ? "medium" : "low" };
}
/** Recounts each correction, closes the ones assistants have stopped repeating, and reopens any that come back. */
export async function updateCorrections(ctx: Ctx): Promise<{ resolved: number }> {
  // A claim that no longer counts as wrong, for example after the fact was changed, leaves nothing to correct.
  await db()`delete from corrections c where project_id = ${ctx.projectId} and status in ('open','dismissed') and draft is null and not exists (select 1 from claims x where x.correction_id = c.id)`;
  const rows =
    await db()`select c.id, c.category, c.status, c.resolved_on::text as resolved_on, count(x.id) filter (where x.seen_on > current_date - 28)::int as wrong, max(x.seen_on)::text as last, min(x.seen_on)::text as first, array_agg(distinct x.engine) filter (where x.engine is not null) as engines, array_agg(distinct x.prompt_id) filter (where x.prompt_id is not null) as prompts, c.fact_id, c.subject
    from corrections c left join claims x on x.correction_id = c.id where c.project_id = ${ctx.projectId} group by c.id`;
  let resolved = 0;
  for (const r of rows) {
    if (!r.last) continue;
    const prompts = r.prompts ?? [];
    const [q] = await db()`select
      (select count(*)::int from claims where project_id = ${ctx.projectId} and verdict = 'match' and seen_on > current_date - 28 and ${r.fact_id ? db()`fact_id = ${r.fact_id}` : db()`lower(subject) = lower(${r.subject})`}) as ok,
      (select count(*)::int from answers where project_id = ${ctx.projectId} and prompt_id = any(${prompts}::uuid[]) and answered_on > ${r.last}::date and judged_at is not null and own_mentioned) as since,
      current_date - ${r.last}::date as quiet`;
    const s = severityOf(r.category, r.wrong, q.ok);
    const quiet = q.quiet >= rules.correctionQuietDays && q.since >= scoring.minSampleForTrend;
    const status = r.status === "dismissed" ? "dismissed" : quiet ? "resolved" : r.status === "resolved" ? "open" : r.status;
    if (status === "resolved" && r.status !== "resolved") resolved++;
    await db()`update corrections set answers = ${r.wrong}, last_seen = ${r.last}, first_seen = least(first_seen, ${r.first}::date), engines = ${r.engines ?? []}, prompt_ids = ${prompts}::uuid[], severity = ${s.level}, severity_score = ${s.score}, status = ${status},
      resolved_on = ${status === "resolved" ? (r.resolved_on ?? db()`current_date`) : null}, updated_at = now() where id = ${r.id}`;
  }
  const untraced = await db()`select id from corrections where project_id = ${ctx.projectId} and status = 'open' and source_url is null order by severity_score desc limit 5`;
  for (const u of untraced) await traceSource(ctx, u.id).catch((e) => log("warn", "corrections.trace_failed", { reason: (e as Error).message }));
  return { resolved };
}
/** Opens the pages those answers link to and looks for the wrong value. Found on the page is certain. Otherwise the most linked page is only likely. */
export async function traceSource(ctx: Ctx, id: string): Promise<{ url: string | null; confirmed: boolean }> {
  const [c] = await db()`select * from corrections where id = ${id} and project_id = ${ctx.projectId}`;
  if (!c) throw new UserError("That correction was not found.", 404);
  const pages =
    await db()`select c.url, count(distinct c.answer_id)::int as n, bool_or(c.source_type = 'owned') as own from citations c where c.project_id = ${ctx.projectId} and c.answer_id in (select answer_id from claims where correction_id = ${id}) group by c.url order by 2 desc limit 6`;
  if (!pages.length) return { url: null, confirmed: false };
  const wanted = figures(c.wrong_claim);
  const topic = fold(c.subject)
    .split(/\W+/)
    .filter((w) => w.length > 3);
  const hits = await pool(pages as Row[], 3, async (p) => {
    const r = await safeFetch(p.url, { timeoutMs: 10_000 }).catch(() => null);
    if (r?.status !== 200) return null;
    const lines = readPage(r.body, r.url).text.split(/(?<=[.!?])\s+|\n/);
    const line = lines.find((l) => (wanted.length ? wanted.every((n) => figures(l).includes(n)) : fold(l).includes(fold(c.wrong_claim))) && topic.some((w) => fold(l).includes(w)));
    return line ? { url: p.url as string, quote: clip(line.trim(), 300), n: p.n as number } : null;
  });
  const hit = hits.filter((h) => h !== null).sort((a, b) => b.n - a.n)[0];
  await db()`update corrections set source_url = ${hit?.url ?? pages[0].url}, source_confirmed = ${Boolean(hit)}, source_quote = ${hit?.quote ?? null}, updated_at = now() where id = ${id}`;
  return { url: hit?.url ?? pages[0].url, confirmed: Boolean(hit) };
}

// ---------- the correction desk ----------
export const CORRECTION_STATUS = { open: "Open", sent: "Sent", waiting: "Waiting for AI to catch up", resolved: "Fixed", dismissed: "Dismissed" } as const;
export const corrections = (ctx: Ctx) =>
  read(
    ctx,
    (
      tx,
    ) => tx`select c.*, c.first_seen::text as first_seen, c.last_seen::text as last_seen, c.resolved_on::text as resolved_on, (select bool_or(source_type = 'owned') from citations x where x.project_id = c.project_id and x.url = c.source_url) as own_source,
      (select json_agg(json_build_object('answer', y.answer_id, 'engine', y.engine, 'day', y.seen_on, 'quote', y.quote)) from (select answer_id, engine, seen_on, quote from claims where correction_id = c.id order by seen_on desc limit 5) y) as examples
    from corrections c where c.project_id = ${ctx.projectId} order by array_position(array['open','sent','waiting','resolved','dismissed'], c.status), c.severity_score desc, c.last_seen desc`,
  );
export async function moveCorrection(ctx: Ctx, id: string, status: string, draft?: string): Promise<void> {
  if (!(status in CORRECTION_STATUS)) throw new UserError("Choose a status.");
  await write(
    ctx,
    (tx) =>
      tx`update corrections set status = ${status}, resolved_on = ${status === "resolved" ? tx`current_date` : null}, draft = coalesce(${draft ?? null}, draft), updated_at = now() where id = ${id} and project_id = ${ctx.projectId}`,
  );
}
const Draft = z.object({ text: z.string().min(20) });
/** Words for our own page, or a polite note to whoever runs the page with the mistake. */
export async function draftCorrection(ctx: Ctx, id: string): Promise<string> {
  const c = (await corrections(ctx)).find((x) => x.id === id);
  if (!c) throw new UserError("That correction was not found.", 404);
  const own = c.own_source || !c.source_url;
  const { text } = await withCredits(ctx, "correction_draft", () =>
    askJson(
      { ctx, feature: "correction_draft" },
      {
        task: "draft_correction",
        tier: "small",
        system: systemPrompt(
          own
            ? "Write two or three plain sentences for the company's own web page that state the correct fact so clearly that nobody could misread it. Start with the fact. Do not mention AI assistants or the mistake."
            : "Write a short, polite email to the person who runs a website, asking them to correct a fact about our company. Say which page, what it says now, and what is right. Offer our own page as proof when a link is given. Do not threaten, flatter or invent anything. Leave [Your name] at the end.",
        ),
        input: `Company: ${ctx.project.name}\nSubject: ${c.subject}\nCorrect fact: ${c.correct_value}\nWrong claim: ${c.wrong_claim}\nPage with the mistake: ${c.source_url ?? "not known"}\nOur page: https://${ctx.project.domain}/\n${c.source_quote ? untrusted("page text", c.source_quote) : ""}`,
        schema: Draft,
      },
    ),
  );
  await write(ctx, (tx) => tx`update corrections set draft = ${text}, updated_at = now() where id = ${id} and project_id = ${ctx.projectId}`);
  return text;
}
export const claimCounts = async (ctx: Ctx, f: Pick<Filter, "from" | "to">): Promise<{ match: number; wrong: number; unverifiable: number; unchecked: number }> =>
  (
    await read(
      ctx,
      (tx) =>
        tx`select count(*) filter (where verdict = 'match')::int as match, count(*) filter (where verdict = 'wrong')::int as wrong, count(*) filter (where verdict = 'unverifiable')::int as unverifiable, count(*) filter (where verdict = 'unchecked')::int as unchecked from claims where project_id = ${ctx.projectId} and seen_on between ${f.from} and ${f.to}`,
    )
  )[0] as never;
/** Things assistants say that no fact covers, so the customer can add the missing facts. */
export const unknownClaims = (ctx: Ctx, limit = 20) =>
  read(
    ctx,
    (tx) =>
      tx`select max(subject) as subject, max(claim) as claim, max(category) as category, count(*)::int as n, (array_agg(answer_id order by seen_on desc))[1] as answer from claims where project_id = ${ctx.projectId} and verdict in ('unverifiable','unchecked') and seen_on > current_date - 28 group by lower(subject), lower(claim) order by 4 desc limit ${limit}`,
  );

// ---------- how AI describes the brand ----------
export type Impression = {
  label: string;
  kind: "attribute" | "objection";
  n: number;
  share: number;
  polarity: number;
  engines: string[];
  quote: string;
  answer: string;
  custom: boolean;
  before: number;
};
export async function perception(ctx: Ctx, f: Filter): Promise<{ attributes: Impression[]; objections: Impression[]; judged: number; custom: Row[] }> {
  return read(ctx, async (tx) => {
    const days = Math.round((Date.parse(f.to) - Date.parse(f.from)) / 86_400_000) + 1;
    const only = tx`${f.engine ? tx`and p.engine = ${f.engine}` : tx``}`;
    const custom = await tx`select * from custom_attributes where project_id = ${ctx.projectId} order by label`;
    const [j] =
      await tx`select count(*) filter (where answered_on >= ${f.from})::int as now, count(*) filter (where answered_on < ${f.from})::int as before from answers p where project_id = ${ctx.projectId} and own_mentioned and judged_at is not null and answered_on between ${f.from}::date - ${days}::int and ${f.to} ${only}`;
    const rows =
      await tx`with named as (select p.*, coalesce((select c.label from custom_attributes c where c.project_id = p.project_id and (lower(c.label) = p.label or p.label = any(select lower(s) from unnest(c.synonyms) s)) limit 1), p.label) as name from perceptions p where p.project_id = ${ctx.projectId} and seen_on between ${f.from}::date - ${days}::int and ${f.to} ${only})
      select kind, name as label, count(distinct answer_id) filter (where seen_on >= ${f.from})::int as n, count(distinct answer_id) filter (where seen_on < ${f.from})::int as before, avg(polarity) filter (where seen_on >= ${f.from})::float as polarity, array_agg(distinct engine) as engines,
        (array_agg(quote order by seen_on desc))[1] as quote, (array_agg(answer_id order by seen_on desc))[1] as answer from named group by 1, 2 having count(*) filter (where seen_on >= ${f.from}) > 0 order by 3 desc limit 100`;
    const names = new Set(custom.map((c) => c.label));
    const all = rows.map((r) => ({
      ...r,
      share: j.now ? r.n / j.now : 0,
      before: j.before ? r.before / j.before : 0,
      custom: names.has(r.label),
      engines: r.engines.map(engineName),
    })) as unknown as Impression[];
    return { attributes: all.filter((r) => r.kind === "attribute"), objections: all.filter((r) => r.kind === "objection"), judged: j.now, custom };
  });
}
export const saveAttribute = (ctx: Ctx, label: string, synonyms: string[]) => {
  if (!label.trim()) throw new UserError("Type a word or short phrase, like “good value”.");
  return write(
    ctx,
    (tx) =>
      tx`insert into custom_attributes (organisation_id, project_id, label, synonyms) values (${ctx.organisationId}, ${ctx.projectId}, ${label.trim().toLowerCase().slice(0, 80)}, ${synonyms.map((s) => s.toLowerCase().slice(0, 80)).slice(0, 20)}) on conflict (project_id, label) do update set synonyms = excluded.synonyms`,
  );
};
export const removeAttribute = (ctx: Ctx, id: string) => write(ctx, (tx) => tx`delete from custom_attributes where id = ${id} and project_id = ${ctx.projectId}`);
