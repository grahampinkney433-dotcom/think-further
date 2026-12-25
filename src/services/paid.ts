import type { Row } from "@/lib/db";
import { type Rate, rate } from "@/lib/metrics";
import { fold } from "@/lib/text";
import { type Ctx, read } from "./context";
import { type Filter, promptTable } from "./measure";
import { type AddResult, addPrompts } from "./prompts";
import { settings } from "./revenue";

const SMALL = new Set("a an and are at best buy can do does for from get how i in is it me my near of on online or the to top uk what where which who with you your".split(" "));
const stem = (w: string) => (w.length > 4 ? w.replace(/(ies|es|s)$/, (m) => (m === "ies" ? "y" : "")) : w);
export const keyWords = (t: string): Set<string> =>
  new Set(
    fold(t)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 1 && !SMALL.has(w))
      .map(stem),
  );
/** How much two phrases share, from 0 to 1, ignoring filler words. */
export function likeness(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / Math.min(a.size, b.size) - 0.15 * Math.abs(a.size - b.size) * (both ? 1 : 0);
}
export type PaidGroup = "overlap" | "cover" | "untracked" | "middle";
export type PaidRow = { term: string; clicks: number; cost: number; conversions: number; value: number; group: PaidGroup; prompt: { id: string; text: string } | null; mentionRate: Rate | null };
const STRONG = 0.6,
  WEAK = 0.25,
  ENOUGH = 20;
/** Puts paid search terms next to how visible the brand is for the closest tracked prompts. Read only: nothing here can change an account. */
export async function paidAndAi(ctx: Ctx, f: Filter): Promise<{ rows: PaidRow[]; currency: string; spend: Record<PaidGroup, number>; total: number; months: string[] }> {
  const s = await settings(ctx);
  const [{ terms, months }, prompts] = await Promise.all([
    read(ctx, async (tx) => ({
      months: (await tx`select distinct month::text as m from ad_terms where project_id = ${ctx.projectId} order by 1 desc limit 3`).map((r) => r.m as string),
      terms:
        await tx`select term, sum(clicks)::int as clicks, coalesce(sum(app.convert(cost, currency, ${s.currency}, month)), 0)::float as cost, sum(conversions)::float as conversions, coalesce(sum(app.convert(conversion_value, currency, ${s.currency}, month)), 0)::float as value
        from ad_terms where project_id = ${ctx.projectId} and month in (select distinct month from ad_terms where project_id = ${ctx.projectId} order by 1 desc limit 3) group by 1 order by 3 desc limit 1000`,
    })),
    promptTable(ctx, f),
  ]);
  const sets = prompts.map((p) => ({ p, words: keyWords(p.text) }));
  const spend: Record<PaidGroup, number> = { overlap: 0, cover: 0, untracked: 0, middle: 0 };
  const rows = terms.map((t: Row): PaidRow => {
    const words = keyWords(t.term);
    const near = sets
      .map((x) => ({ p: x.p, like: likeness(words, x.words) }))
      .filter((x) => x.like >= 0.6)
      .sort((a, b) => b.like - a.like)
      .slice(0, 5);
    const sum = near.reduce((a, x) => ({ k: a.k + (x.p.metrics?.mentionRate.k ?? 0), n: a.n + (x.p.metrics?.mentionRate.n ?? 0) }), { k: 0, n: 0 });
    const r = near.length ? rate(sum.k, sum.n) : null;
    // A group is only named when the whole likely range sits on one side of the line.
    const group: PaidGroup = !near.length
      ? "untracked"
      : !r || r.n < ENOUGH
        ? "middle"
        : (r.low as number) >= STRONG - 0.1 && (r.value as number) >= STRONG
          ? "overlap"
          : (r.high as number) <= WEAK + 0.1 && (r.value as number) <= WEAK
            ? "cover"
            : "middle";
    spend[group] += t.cost;
    return { term: t.term, clicks: t.clicks, cost: t.cost, conversions: t.conversions, value: t.value, group, prompt: near[0] ? { id: near[0].p.id, text: near[0].p.text } : null, mentionRate: r };
  });
  return { rows, currency: s.currency, spend, total: rows.reduce((a, r) => a + r.cost, 0), months };
}
/** Turns chosen search terms into tracked prompts. Someone who converts from an advert is worth more, so those start with a higher value. */
export async function trackTerms(ctx: Ctx, terms: string[]): Promise<AddResult> {
  return addPrompts(
    ctx,
    terms.slice(0, 200).map((text) => ({ text, origin: "ad_terms", tags: ["from google ads"], intent: "commercial" })),
  );
}
