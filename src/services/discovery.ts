import { z } from "zod";
import { enqueue } from "@/jobs/queue";
import { LANGUAGE_NAMES, location } from "@/lib/config";
import { db } from "@/lib/db";
import { domainOf } from "@/lib/domains";
import { UserError } from "@/lib/errors";
import { isoDay } from "@/lib/format";
import { log } from "@/lib/log";
import { safeFetch } from "@/lib/net";
import { type Page, readPage } from "@/lib/page";
import { askJson, llmReady, systemPrompt, untrusted } from "@/providers/llm";
import { type Ctx, write } from "./context";
import { addPrompts } from "./prompts";
import { scheduleRuns } from "./tracking";

const Found = z.object({
  brand: z.string(),
  aliases: z.array(z.string()).max(8),
  industry: z.string(),
  summary: z.string(),
  competitors: z.array(z.object({ name: z.string(), domain: z.string() })).max(12),
  prompts: z.array(z.object({ text: z.string(), topic: z.string() })).max(20),
});
export type Discovery = z.infer<typeof Found> & { source: "model" | "page" | "none"; note: string | null };
const SYSTEM = systemPrompt(`You help set up tracking for a business from its home page.
- brand: the name customers use, without "Ltd" or "Inc".
- aliases: other names and spellings customers really use. An empty list is fine.
- industry: two to four words.
- summary: one plain sentence on what it sells and to whom.
- competitors: up to 6 real, well-known companies that sell the same thing in the same country, with their main website domain. Leave out any you are not sure exist.
- prompts: 10 questions a customer would ask an AI assistant before buying. 8 must not name any brand. 2 should name this brand, such as "is X any good". Under 15 words each. Never include anyone's personal details. Give each a topic of one to three words.`);

const organisation = (p: Page): string | null => {
  const s = p.schema.find((x) => ([] as string[]).concat(x["@type"] ?? []).some((t) => /Organization|LocalBusiness|Store|Corporation|Brand/.test(t)) && typeof x.name === "string");
  return s ? String(s.name) : null;
};
const alsoKnownAs = (name: string, others: string[]): string[] => {
  const seen = new Set([name.trim().toLowerCase()]);
  return others.map((o) => o.trim()).filter((o) => o && !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase()));
};
/** Reads the home page and works out the brand, its rivals and starter prompts. Every field can be edited before it is used. */
export async function discover(ctx: Ctx): Promise<Discovery> {
  const empty: Discovery = { brand: ctx.project.name, aliases: [], industry: "", summary: "", competitors: [], prompts: [], source: "none", note: null };
  let page: Page;
  try {
    const r = await safeFetch(`https://${ctx.project.domain}`);
    if (r.status >= 400) throw new Error(`status ${r.status}`);
    page = readPage(r.body, r.url);
  } catch (e) {
    log("info", "discover.unreachable", { reason: (e as Error).message });
    return { ...empty, note: "We could not read your home page, so please fill this in yourself." };
  }
  const fallback: Discovery = {
    ...empty,
    aliases: alsoKnownAs(ctx.project.name, [organisation(page) ?? ""]),
    summary: page.description,
    source: "page",
    note: "Suggestions are not switched on yet, so please add competitors and prompts yourself.",
  };
  if (!llmReady("small")) return fallback;
  try {
    const found = await askJson(
      { ctx, feature: "onboarding" },
      {
        task: "discover_brand",
        tier: "small",
        system: SYSTEM,
        schema: Found,
        cacheDays: 7,
        input: `Website: ${ctx.project.domain}\nBrand, as the customer typed it: ${ctx.project.name.replace(/\s+/g, " ")}\nCountry: ${location(ctx.project.country).name}\nWrite the prompts in ${LANGUAGE_NAMES[ctx.project.language] ?? "English"}.\n\n${untrusted("home page", `${page.title}\n${page.description}\n${page.headings.map((h) => h.text).join("\n")}\n${page.text.slice(0, 5000)}`)}`,
      },
    );
    return {
      ...found,
      brand: ctx.project.name, // what the customer typed is right by definition
      aliases: alsoKnownAs(ctx.project.name, [found.brand, ...found.aliases]),
      competitors: found.competitors.flatMap((c) => {
        const d = domainOf(c.domain);
        return c.name && d !== ctx.project.domain ? [{ name: c.name, domain: d ?? "" }] : [];
      }),
      source: "model",
      note: null,
    };
  } catch (e) {
    log("warn", "discover.failed", { reason: (e as Error).message });
    return fallback;
  }
}

/** Saves the choices from set-up and starts the first checks. */
export async function finishSetup(
  ctx: Ctx,
  input: { brand: string; aliases: string[]; industry: string; competitors: { name: string; domain: string }[]; prompts: string[]; topics?: Record<string, string> },
): Promise<{ refused: string[] }> {
  const prompts = input.prompts
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, ctx.access.plan.prompts);
  if (!prompts.length) throw new UserError("Keep at least one prompt.");
  if (!input.brand.trim()) throw new UserError("Enter your brand name.");
  await write(ctx, async (tx) => {
    await tx`update brands set name = ${input.brand.trim().slice(0, 120)}, aliases = ${input.aliases.slice(0, 20)} where project_id = ${ctx.projectId} and kind = 'own'`;
    await tx`update projects set industry = ${input.industry.slice(0, 80) || null} where id = ${ctx.projectId}`;
    for (const c of input.competitors.filter((x) => x.name.trim()).slice(0, 50)) {
      const d = domainOf(c.domain);
      await tx`insert into brands (organisation_id, project_id, kind, name, domains) values (${ctx.organisationId}, ${ctx.projectId}, 'competitor', ${c.name.trim().slice(0, 120)}, ${d ? [d] : []}) on conflict do nothing`;
    }
  });
  const r = await addPrompts(
    ctx,
    prompts.map((text) => ({ text, topic: input.topics?.[text] ?? null, origin: "setup" })),
  );
  if (!r.added.length && r.refused.length) throw new UserError(r.refused[0].why);
  await scheduleRuns(isoDay(), ctx.projectId); // now, so the next page can show progress
  await enqueue("start_project", { projectId: ctx.projectId });
  return { refused: r.refused.map((x) => `${x.text}: ${x.why}`) };
}
export const hasPrompts = async (projectId: string): Promise<boolean> => (await db()`select 1 from prompts where project_id = ${projectId} and status <> 'suggested' limit 1`).length > 0;
