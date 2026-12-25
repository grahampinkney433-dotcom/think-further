import type { Row } from "@/lib/db";
import { cleanUrl } from "@/lib/domains";
import { UserError } from "@/lib/errors";
import { fold } from "@/lib/text";
import { audit, type Ctx, read, write } from "./context";

export const FACT_KINDS = { price: "Price", hours: "Opening hours", availability: "What you sell", location: "Location", feature: "Feature", company: "Company", general: "Other" } as const;
export type FactKind = keyof typeof FACT_KINDS;
export const brandKit = async (ctx: Ctx): Promise<Row> => (await read(ctx, (tx) => tx`select * from brand_kits where project_id = ${ctx.projectId}`))[0];
export async function saveVoice(ctx: Ctx, v: { tone: string; approvedClaims: string[]; bannedPhrases: string[] }): Promise<void> {
  await write(
    ctx,
    (
      tx,
    ) => tx`insert into brand_kits (project_id, organisation_id, tone, approved_claims, banned_phrases) values (${ctx.projectId}, ${ctx.organisationId}, ${v.tone.slice(0, 2000)}, ${v.approvedClaims.slice(0, 100)}, ${v.bannedPhrases.slice(0, 200)})
      on conflict (project_id) do update set tone = excluded.tone, approved_claims = excluded.approved_claims, banned_phrases = excluded.banned_phrases, updated_at = now()`,
  );
  await audit(ctx, "brand_kit.voice_saved");
}
export const facts = (ctx: Ctx) => read(ctx, (tx) => tx`select * from brand_facts where project_id = ${ctx.projectId} order by category, subject`);
/** A changed fact means every recent claim is looked at again. */
const recheck = async (tx: any, ctx: Ctx) =>
  tx`update claims set verdict = 'unchecked', fact_id = null, correction_id = null where project_id = ${ctx.projectId} and seen_on > current_date - 60 and verdict <> 'unchecked'`;
export async function saveFact(ctx: Ctx, f: { category: string; subject: string; value: string; sourceUrl?: string }, id?: string): Promise<void> {
  if (!f.subject.trim() || !f.value.trim()) throw new UserError("Say what the fact is about, and what is true.");
  if (!(f.category in FACT_KINDS)) throw new UserError("Choose a kind of fact.");
  const row = { category: f.category, subject: f.subject.trim().slice(0, 200), value: f.value.trim().slice(0, 500), source_url: f.sourceUrl ? cleanUrl(f.sourceUrl) : null };
  await write(ctx, async (tx) => {
    const same =
      await tx`select id from brand_facts where project_id = ${ctx.projectId} and lower(subject) = ${row.subject.toLowerCase()} and category = ${row.category} ${id ? tx`and id <> ${id}` : tx``}`;
    if (same.length) throw new UserError("You already have a fact about that. Change it instead.");
    if (id) await tx`update brand_facts set ${tx(row)}, updated_at = now() where id = ${id} and project_id = ${ctx.projectId}`;
    else await tx`insert into brand_facts ${tx({ ...row, organisation_id: ctx.organisationId, project_id: ctx.projectId })}`;
    await recheck(tx, ctx);
  });
}
export const removeFact = (ctx: Ctx, id: string) =>
  write(ctx, async (tx) => {
    await tx`delete from brand_facts where id = ${id} and project_id = ${ctx.projectId}`;
    await recheck(tx, ctx);
  });

/** Words the brand never uses, found in a text. */
export const bannedIn = (text: string, banned: string[]): string[] => {
  const t = ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  return banned.filter(
    (b) =>
      b.trim() &&
      t.includes(
        ` ${fold(b)
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim()} `,
      ),
  );
};
