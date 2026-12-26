import { z } from "zod";
import { classifyPrompt } from "@/lib/classify";
import { engineName, LANGUAGE_NAMES, LIVE_ENGINES, location, locations } from "@/lib/config";
import { headerKey, parseCsv, parseTable } from "@/lib/csv";
import { db, json, type Row } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { findPersonalData } from "@/lib/pii";
import { fold } from "@/lib/text";
import { dataForSeoReady, placesIn } from "@/providers/answers/dataforseo";
import { askJson, systemPrompt, untrusted } from "@/providers/llm";
import { brandsOf } from "./analysis";
import { audit, type Ctx, read, write } from "./context";
import { assertPromptQuota, withCredits } from "./quota";

export type PromptInput = {
  text: string;
  country?: string;
  city?: string | null;
  language?: string;
  topic?: string | null;
  category?: string | null;
  tags?: string[];
  intent?: string;
  funnel?: string;
  engines?: string[] | null;
  frequency?: "daily" | "weekly";
  personaId?: string | null;
  basedOn?: string | null;
  segmentId?: string | null;
  origin?: string;
  demand?: number | null;
  demandSource?: string | null;
};
export const INTENTS = ["informational", "commercial", "transactional", "navigational"];
export const FUNNELS = ["awareness", "consideration", "decision", "retention"];

/** Matches a typed city to the exact place name the engines need. */
export async function resolveCity(country: string, typed: string): Promise<string> {
  if (!dataForSeoReady()) throw new UserError("City tracking needs the search data provider, which is not connected yet.", 503);
  const key = `places:${country}`;
  const [hit] = await db()`select payload from research_cache where key = ${key} and expires_at > now()`;
  const list = (hit?.payload as string[] | undefined) ?? (await placesIn(country));
  if (!hit)
    await db()`insert into research_cache (key, payload, expires_at) values (${key}, ${json(db(), list)}, now() + interval '30 days') on conflict (key) do update set payload = excluded.payload, expires_at = excluded.expires_at`;
  const want = fold(typed.trim());
  const exact = list.find((p) => fold(p) === want) ?? list.filter((p) => fold(p.split(",")[0]) === want).sort((a, b) => a.length - b.length)[0];
  if (exact) return exact;
  const near = list
    .filter((p) => fold(p).startsWith(want.slice(0, 4)))
    .slice(0, 3)
    .map((p) => p.split(",")[0]);
  throw new UserError(`We could not find “${typed}” in ${location(country).name}.${near.length ? ` Did you mean ${near.join(", ")}?` : ""}`);
}

export type AddResult = { added: string[]; duplicates: number; refused: { text: string; why: string }[] };
export async function addPrompts(ctx: Ctx, inputs: PromptInput[], status: "active" | "suggested" = "active"): Promise<AddResult> {
  if (inputs.length > 2000) throw new UserError("Add up to 2,000 prompts at a time.");
  const list = await brandsOf(ctx.projectId);
  const refused: AddResult["refused"] = [];
  const rows: Row[] = [];
  const cities = new Map<string, string>();
  for (const i of inputs) {
    const text = i.text.replace(/\s+/g, " ").trim();
    const country = (i.country || ctx.project.country).toUpperCase();
    const language = (
      i.language ||
      (i.country && i.country.toUpperCase() !== ctx.project.country ? locations.find((l) => l.country === country)?.languages[0] : ctx.project.language) ||
      "en"
    ).toLowerCase();
    const personal = findPersonalData(text);
    if (text.length < 3 || text.length > 500) refused.push({ text, why: "Prompts need 3 to 500 characters." });
    else if (personal) refused.push({ text, why: `This looks like it contains ${personal}. Prompts must not hold personal data.` });
    else if (!locations.some((l) => l.country === country)) refused.push({ text, why: `We do not track ${country} yet.` });
    else if (!LANGUAGE_NAMES[language]) refused.push({ text, why: `We do not support the language ${language} yet.` });
    else {
      let city: string | null = null;
      if (i.city?.trim()) {
        const k = `${country}|${i.city}`;
        try {
          if (!cities.has(k)) cities.set(k, await resolveCity(country, i.city));
          city = cities.get(k) as string;
        } catch (e) {
          refused.push({ text, why: (e as Error).message });
          continue;
        }
      }
      const c = classifyPrompt(text, list);
      const engines = i.engines?.filter((e) => LIVE_ENGINES.some((x) => x.id === e));
      rows.push({
        organisation_id: ctx.organisationId,
        project_id: ctx.projectId,
        text,
        country,
        city,
        language,
        topic: i.topic?.trim().slice(0, 80) || null,
        category: i.category?.trim().slice(0, 80) || null,
        tags: [...new Set((i.tags ?? []).map((t) => t.trim().slice(0, 40)).filter(Boolean))],
        branded: c.branded,
        intent: INTENTS.includes(i.intent ?? "") ? i.intent : c.intent,
        funnel: FUNNELS.includes(i.funnel ?? "") ? i.funnel : c.funnel,
        engines: engines?.length ? engines : null,
        frequency: i.frequency === "weekly" ? "weekly" : "daily",
        status,
        origin: i.origin ?? "manual",
        persona_id: i.personaId || null,
        based_on: i.basedOn || null,
        segment_id: i.segmentId || null,
        demand: i.demand ?? null,
        demand_source: i.demandSource ?? null,
      });
    }
  }
  if (!rows.length) return { added: [], duplicates: 0, refused };
  const added = await write(ctx, async (tx) => {
    const ids: string[] = [];
    for (let i = 0; i < rows.length; i += 500) ids.push(...(await tx`insert into prompts ${tx(rows.slice(i, i + 500) as never)} on conflict do nothing returning id`).map((r) => r.id));
    if (status === "active") await assertPromptQuota(tx, ctx);
    return ids;
  });
  if (status === "active" && added.length) await audit(ctx, "prompts.added", `${added.length} prompts`);
  return { added, duplicates: rows.length - added.length, refused };
}

/** Pasted lines, or a CSV with a "prompt" column and any of the other fields. */
export function readImport(text: string): PromptInput[] {
  const [head] = parseCsv(text);
  const keys = (head ?? []).map(headerKey);
  const main = ["prompt", "text", "question", "query", "keyword"].find((k) => keys.includes(k));
  if (!main)
    return text
      .split(/\r?\n/)
      .map((l) => l.replace(/^["'\s•*-]+|["'\s]+$/g, "").replace(/^\d+[.)]\s+/, ""))
      .filter(Boolean)
      .map((t) => ({ text: t, origin: "import" }));
  const many = (v?: string) =>
    (v ?? "")
      .split(/[;|,]/)
      .map((x) => x.trim())
      .filter(Boolean);
  return parseTable(text)
    .filter((r) => r[main])
    .map((r) => ({
      text: r[main],
      country: r.country || undefined,
      city: r.city || null,
      language: r.language || undefined,
      topic: r.topic || null,
      category: r.category || null,
      tags: many(r.tags),
      intent: r.intent?.toLowerCase(),
      funnel: (r.funnel || r.funnel_stage)?.toLowerCase(),
      engines: many(r.engines)
        .map((e) => LIVE_ENGINES.find((x) => x.id === e.toLowerCase() || x.name.toLowerCase() === e.toLowerCase())?.id ?? "")
        .filter(Boolean),
      frequency: r.frequency?.toLowerCase() === "weekly" ? "weekly" : "daily",
      origin: "import",
    }));
}

export type PromptPatch = Partial<{
  status: string;
  topic: string | null;
  category: string | null;
  addTags: string[];
  removeTags: string[];
  intent: string;
  funnel: string;
  engines: string[] | null;
  frequency: string;
  personaId: string | null;
  segmentId: string | null;
  commercialValue: number | null;
  branded: boolean;
}>;
export async function editPrompts(ctx: Ctx, ids: string[], p: PromptPatch): Promise<number> {
  if (!ids.length) throw new UserError("Choose at least one prompt.");
  const set: Row = {};
  if (p.status && ["active", "paused", "archived"].includes(p.status)) set.status = p.status;
  if (p.topic !== undefined) set.topic = p.topic?.slice(0, 80) || null;
  if (p.category !== undefined) set.category = p.category?.slice(0, 80) || null;
  if (p.intent && INTENTS.includes(p.intent)) set.intent = p.intent;
  if (p.funnel && FUNNELS.includes(p.funnel)) set.funnel = p.funnel;
  if (p.engines !== undefined) set.engines = p.engines?.length ? p.engines.filter((e) => LIVE_ENGINES.some((x) => x.id === e)) : null;
  if (p.frequency === "daily" || p.frequency === "weekly") set.frequency = p.frequency;
  if (p.personaId !== undefined) set.persona_id = p.personaId;
  if (p.segmentId !== undefined) set.segment_id = p.segmentId;
  if (p.commercialValue !== undefined) set.commercial_value = p.commercialValue === null ? null : Math.min(1, Math.max(0, p.commercialValue));
  if (p.branded !== undefined) set.branded = p.branded;
  if (!Object.keys(set).length && !p.addTags?.length && !p.removeTags?.length) throw new UserError("Choose what to change.");
  const n = await write(ctx, async (tx) => {
    const mine = tx`project_id = ${ctx.projectId} and id = any(${ids}::uuid[])`;
    let rows = 0;
    if (Object.keys(set).length) rows = (await tx`update prompts set ${tx(set)} where ${mine}`).count;
    if (p.addTags?.length) rows = (await tx`update prompts set tags = (select coalesce(array_agg(distinct t), '{}') from unnest(tags || ${p.addTags}::text[]) t) where ${mine}`).count;
    if (p.removeTags?.length) rows = (await tx`update prompts set tags = (select coalesce(array_agg(t), '{}') from unnest(tags) t where t <> all(${p.removeTags}::text[])) where ${mine}`).count;
    if (set.status === "active") await assertPromptQuota(tx, ctx);
    return rows;
  });
  if (set.status) await audit(ctx, `prompts.${set.status}`, `${n} prompts`);
  return n;
}
export const suggestions = (ctx: Ctx) =>
  read(
    ctx,
    (tx) =>
      tx`select id, text, topic, origin, demand, branded, intent from prompts where project_id = ${ctx.projectId} and status = 'suggested' order by demand desc nulls last, created_at desc limit 200`,
  );
export const dismissSuggestions = (ctx: Ctx, ids: string[]) => write(ctx, (tx) => tx`delete from prompts where project_id = ${ctx.projectId} and status = 'suggested' and id = any(${ids}::uuid[])`);

const Ideas = z.object({ prompts: z.array(z.object({ text: z.string(), topic: z.string() })).max(40) });
const IDEAS = systemPrompt(
  "You write questions that real customers type into AI assistants when choosing what to buy or who to hire. Each is natural, specific and under 15 words. Most must not name any brand. Never include a person's name, address or contact details. Give each a short topic of one to three words, and reuse topics. Do not repeat a question already tracked.",
);
export type SuggestSource = "website" | "keywords" | "search_console" | "competitors";
/** P22: ideas from a page, keywords, real search queries or competitors. Saved as suggestions for a person to accept. */
export async function suggestPrompts(ctx: Ctx, source: SuggestSource, input = ""): Promise<number> {
  let material = "";
  if (source === "website") {
    const { safeFetch } = await import("@/lib/net");
    const { readPage } = await import("@/lib/page");
    const page = readPage((await safeFetch(input || `https://${ctx.project.domain}`)).body, input);
    material = untrusted("page", `${page.title}\n${page.description}\n${page.text.slice(0, 6000)}`);
  } else if (source === "keywords") {
    if (!input.trim()) throw new UserError("Enter some keywords, one per line.");
    material = untrusted("keywords", input.slice(0, 4000));
  } else if (source === "search_console") {
    const rows = await read(
      ctx,
      (tx) =>
        tx`select query, sum(impressions)::int as n from search_daily where project_id = ${ctx.projectId} and day > current_date - 90 group by 1 having sum(impressions) >= 10 order by 2 desc limit 150`,
    );
    if (!rows.length) throw new UserError("Connect Search Console first, or wait for its first import.");
    material = untrusted("search queries", rows.map((r) => r.query).join("\n"));
  } else {
    const rows = await read(ctx, (tx) => tx`select name, domains from brands where project_id = ${ctx.projectId} and kind = 'competitor' and status = 'active' limit 20`);
    if (!rows.length) throw new UserError("Add a competitor first.");
    material = untrusted("competitors", rows.map((r) => `${r.name} ${r.domains.join(" ")}`).join("\n"));
  }
  const tracked = await read(ctx, (tx) => tx`select text from prompts where project_id = ${ctx.projectId} and status <> 'archived' limit 200`);
  const { prompts } = await withCredits(ctx, "prompt_ideas", () =>
    askJson(
      { ctx, feature: "prompt_ideas" },
      {
        task: "suggest_prompts",
        tier: "small",
        system: IDEAS,
        schema: Ideas,
        input: `Brand: ${ctx.project.name} (${ctx.project.industry ?? "industry not given"}). Country: ${location(ctx.project.country).name}. Write in ${LANGUAGE_NAMES[ctx.project.language] ?? "English"}. Suggest 15 questions from this ${source.replace("_", " ")} material.\n\n${material}\n\n${untrusted("already tracked", tracked.map((t) => t.text).join("\n"))}`,
      },
    ),
  );
  return (
    await addPrompts(
      ctx,
      prompts.map((p) => ({ ...p, origin: source })),
      "suggested",
    )
  ).added.length;
}
export const engineList = (ids: string[] | null) => (ids ? ids.map(engineName).join(", ") : "All project engines");
