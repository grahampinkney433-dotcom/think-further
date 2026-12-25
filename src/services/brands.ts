import { z } from "zod";
import { enqueue } from "@/jobs/queue";
import { db, type Row } from "@/lib/db";
import { domainOf } from "@/lib/domains";
import { UserError } from "@/lib/errors";
import { findMentions, type TrackedBrand } from "@/lib/extract";
import { pool } from "@/lib/http";
import { fold } from "@/lib/text";
import { askJson, llmReady, systemPrompt, untrusted } from "@/providers/llm";
import { audit, type Ctx, read, systemContext, write } from "./context";

export const NAME_BRANDS = systemPrompt(
  "List the companies or brands this answer recommends or describes as options, in the order they appear. Use the exact names written. Leave out publishers, review sites and social networks.",
);

export const BRAND_KINDS = { own: "Your brand", sub_brand: "Sub-brand", product_line: "Product line", competitor: "Competitor" } as const;
export type BrandInput = { kind: keyof typeof BRAND_KINDS; name: string; aliases?: string[]; domains?: string[]; contextWords?: string[]; excludePhrases?: string[] };

export const allBrands = (ctx: Ctx) => read(ctx, (tx) => tx`select * from brands where project_id = ${ctx.projectId} and status <> 'rejected' order by (kind = 'own') desc, kind, status, created_at`);
const tidy = (i: BrandInput): Row => {
  const name = i.name.replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 120) throw new UserError("Enter a brand name of 2 to 120 characters.");
  const domains = (i.domains ?? []).map((d) => {
    const v = domainOf(d);
    if (!v) throw new UserError(`“${d}” is not a website address.`);
    return v;
  });
  const list = (v?: string[]) => [...new Set((v ?? []).map((x) => x.trim().slice(0, 120)).filter((x) => x.length > 1))].slice(0, 50);
  return {
    name,
    domains: [...new Set(domains)],
    aliases: list(i.aliases).filter((a) => a.toLowerCase() !== name.toLowerCase()),
    context_words: list(i.contextWords),
    exclude_phrases: list(i.excludePhrases),
  };
};
export async function saveBrand(ctx: Ctx, input: BrandInput, id?: string): Promise<string> {
  const row = tidy(input);
  const saved = await write(ctx, async (tx) => {
    const [clash] = await tx`select id, status from brands where project_id = ${ctx.projectId} and lower(name) = lower(${row.name}) and id is distinct from ${id ?? null}`;
    if (clash?.status === "active") throw new UserError(`${row.name} is already on your list.`);
    const target = id ?? clash?.id;
    if (target) return (await tx`update brands set ${tx({ ...row, status: "active", ...(id ? {} : { kind: input.kind }) })} where id = ${target} and project_id = ${ctx.projectId} returning id`)[0];
    if (input.kind === "own") throw new UserError("A project has one main brand. Add a sub-brand or product line instead.");
    return (await tx`insert into brands ${tx({ ...row, kind: input.kind, organisation_id: ctx.organisationId, project_id: ctx.projectId } as never)} returning id`)[0];
  });
  if (!saved) throw new UserError("That brand was not found.", 404);
  await audit(ctx, id ? "brand.changed" : "brand.added", row.name);
  await enqueue("reanalyse", { projectId: ctx.projectId });
  return saved.id;
}
export async function removeBrand(ctx: Ctx, id: string): Promise<void> {
  const rows = await write(ctx, (tx) => tx`delete from brands where id = ${id} and project_id = ${ctx.projectId} and kind <> 'own' returning name`);
  if (!rows.length) throw new UserError("Your main brand cannot be removed.");
  await audit(ctx, "brand.removed", rows[0].name);
  await enqueue("reanalyse", { projectId: ctx.projectId });
}
/** Suggested competitors wait for a person. Accepting one reads the stored answers again. */
export async function suggestBrands(ctx: Ctx, list: { name: string; domain: string | null }[]): Promise<number> {
  if (!list.length) return 0;
  const rows = await write(
    ctx,
    (tx) =>
      tx`insert into brands ${tx(list.map((c) => ({ organisation_id: ctx.organisationId, project_id: ctx.projectId, kind: "competitor", name: c.name.slice(0, 120), domains: c.domain ? [c.domain] : [], status: "suggested" })))} on conflict do nothing returning id`,
  );
  return rows.length;
}
export async function decideBrand(ctx: Ctx, id: string, accept: boolean): Promise<void> {
  await write(ctx, (tx) => tx`update brands set status = ${accept ? "active" : "rejected"} where id = ${id} and project_id = ${ctx.projectId} and status = 'suggested'`);
  if (accept) await enqueue("reanalyse", { projectId: ctx.projectId });
}

const Named = z.object({ brands: z.array(z.string()).max(40) });
/** Finds brands that AI assistants keep naming but nobody is tracking. A name must appear in several answers, word for word, before it is suggested. */
export async function findNewCompetitors(projectId: string, sample = 24): Promise<number> {
  if (!llmReady("small")) return 0;
  const ctx = await systemContext(projectId);
  const known = (await db()`select id, kind, name, aliases, domains, context_words, exclude_phrases from brands where project_id = ${projectId}`) as unknown as TrackedBrand[];
  const answers = await db()`select r.text from (select distinct on (a.prompt_id, a.engine) a.raw_answer_id, a.answered_on from answers a join prompts p on p.id = a.prompt_id
      where a.project_id = ${projectId} and a.has_answer and a.answered_on > current_date - 8 and not p.branded order by a.prompt_id, a.engine, a.answered_on desc) x
    join raw_answers r on r.id = x.raw_answer_id and r.answered_on = x.answered_on order by md5(r.id::text) limit ${sample}`;
  const seen = new Map<string, { name: string; n: number }>();
  await pool(answers as unknown as { text: string }[], 6, async (a) => {
    const found = await askJson(
      { ctx, feature: "analysis", kind: "scheduled" },
      { task: "name_brands", tier: "small", system: NAME_BRANDS, input: untrusted("answer", a.text), schema: Named, cacheDays: 7 },
    ).catch(() => null);
    for (const name of new Set(found?.brands.filter((b) => b.length > 1 && b.length <= 80 && a.text.includes(b) && !findMentions(b, known).mentions.length)))
      seen.set(fold(name), { name, n: (seen.get(fold(name))?.n ?? 0) + 1 });
  });
  const need = Math.max(3, Math.ceil(answers.length * 0.15));
  return suggestBrands(
    ctx,
    [...seen.values()]
      .filter((s) => s.n >= need)
      .sort((a, b) => b.n - a.n)
      .slice(0, 5)
      .map((s) => ({ name: s.name, domain: null })),
  );
}
