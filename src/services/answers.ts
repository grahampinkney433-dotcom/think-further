import type { Row } from "@/lib/db";
import { findMentions, type Mention, type TrackedBrand } from "@/lib/extract";
import { type DiffPart, diffText } from "@/lib/text";
import { type Ctx, read } from "./context";
import type { Filter } from "./measure";

export type AnswerFilter = Partial<Filter> & { mentioned?: string; cited?: string; notMentioned?: string; domain?: string; url?: string; feature?: string; limit?: number; offset?: number };
/** The evidence behind any number. Never includes the text, which stays inside the app. */
export const listAnswers = (ctx: Ctx, f: AnswerFilter) =>
  read(
    ctx,
    (
      tx,
    ) => tx`select a.id, a.answered_on::text as day, a.engine, a.country, a.has_answer, a.own_mentioned, a.own_cited, a.own_position, a.citation_count, a.sentiment, a.sentiment_quote, a.recommended, a.judged_at, a.judge_error, p.id as prompt_id, p.text as prompt, r.slot,
      (select array_agg(b.name order by m.position) from mentions m join brands b on b.id = m.brand_id where m.answer_id = a.id and m.answered_on = a.answered_on and b.kind in ('own','competitor')) as brands
    from answers a join prompts p on p.id = a.prompt_id left join runs r on r.id = a.run_id where a.project_id = ${ctx.projectId}
      ${f.from ? tx`and a.answered_on >= ${f.from}` : tx``} ${f.to ? tx`and a.answered_on <= ${f.to}` : tx``} ${f.engine ? tx`and a.engine = ${f.engine}` : tx``} ${f.prompt ? tx`and a.prompt_id = ${f.prompt}` : tx``}
      ${f.country ? tx`and a.country = ${f.country}` : tx``} ${f.topic ? tx`and coalesce(p.topic, 'No topic') = ${f.topic}` : tx``} ${f.tag ? tx`and ${f.tag} = any(p.tags)` : tx``} ${f.branded ? tx`and p.branded = ${f.branded === "yes"}` : tx``}
      ${f.mentioned ? tx`and exists (select 1 from mentions m where m.answer_id = a.id and m.answered_on = a.answered_on and m.brand_id::text = ${f.mentioned})` : tx``}
      ${f.notMentioned ? tx`and a.has_answer and not exists (select 1 from mentions m where m.answer_id = a.id and m.answered_on = a.answered_on and m.brand_id::text = ${f.notMentioned})` : tx``}
      ${f.cited ? tx`and a.own_cited` : tx``} ${f.domain ? tx`and exists (select 1 from citations c where c.answer_id = a.id and c.answered_on = a.answered_on and (c.domain = ${f.domain} or c.host = ${f.domain}))` : tx``}
      ${f.url ? tx`and exists (select 1 from citations c where c.answer_id = a.id and c.answered_on = a.answered_on and c.url = ${f.url})` : tx``}
      ${f.feature ? tx`and ${f.feature} = any(a.features)` : tx``}
    order by a.answered_on desc, a.analysed_at desc limit ${Math.min(f.limit ?? 50, 500)} offset ${f.offset ?? 0}`,
  );

export type FullAnswer = {
  answer: Row;
  raw: Row;
  prompt: Row;
  citations: Row[];
  mentions: Row[];
  claims: Row[];
  found: { text: string; mentions: Mention[] };
  brands: TrackedBrand[];
  history: Row[];
  previous: { id: string; day: string; diff: DiffPart[] } | null;
};
export async function getAnswer(ctx: Ctx, id: string, compareTo?: string): Promise<FullAnswer | null> {
  return read(ctx, async (tx) => {
    const [answer] = await tx`select *, answered_on::text as day from answers where id = ${id} and project_id = ${ctx.projectId}`;
    if (!answer) return null;
    const [raw] = await tx`select * from raw_answers where id = ${answer.raw_answer_id} and answered_on = ${answer.day}`;
    const [prompt] = await tx`select * from prompts where id = ${answer.prompt_id}`;
    const [citations, mentions, claims, brands, history] = await Promise.all([
      tx`select * from citations where answer_id = ${id} and answered_on = ${answer.day} order by position`,
      tx`select m.*, b.name, b.kind from mentions m join brands b on b.id = m.brand_id where m.answer_id = ${id} and m.answered_on = ${answer.day} order by m.position`,
      tx`select * from claims where answer_id = ${id}`,
      tx`select id, kind, name, aliases, domains, context_words, exclude_phrases from brands where project_id = ${ctx.projectId} and status = 'active'`,
      tx`select id, answered_on::text as day, own_mentioned, own_position, own_cited, sentiment from answers where prompt_id = ${answer.prompt_id} and engine = ${answer.engine} and project_id = ${ctx.projectId} order by answered_on desc, analysed_at desc limit 60`,
    ]);
    const at = history.findIndex((h) => h.id === id);
    const target = compareTo ? history.find((h) => h.id === compareTo) : history[at + 1];
    let previous: FullAnswer["previous"] = null;
    if (target && target.id !== id) {
      const [old] = await tx`select r.text from answers a join raw_answers r on r.id = a.raw_answer_id and r.answered_on = a.answered_on where a.id = ${target.id}`;
      if (old) previous = { id: target.id, day: target.day, diff: diffText(old.text, raw.text) };
    }
    const list = brands as unknown as TrackedBrand[];
    return { answer, raw, prompt, citations, mentions, claims, brands: list, found: findMentions(raw.markdown, list), history, previous };
  });
}
