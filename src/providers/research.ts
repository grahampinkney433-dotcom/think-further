import { LANGUAGE_NAMES, location, providers } from "@/lib/config";
import { cleanUrl, hostOf } from "@/lib/domains";
import { dataForSeo, dataForSeoLive } from "./answers/dataforseo";

type Obj = Record<string, any>;
const prices = providers.dataforseo.prices;
export type SeenQuestion = {
  question: string;
  volume: number | null;
  sources: { url: string; title: string; domain: string }[];
  brands: string[];
  searches: string[];
  firstSeen: string | null;
  lastSeen: string | null;
};
export type Research = { total: number; questions: SeenQuestion[] };
export const RESEARCH_ENGINES = { chat_gpt: "ChatGPT", google: "Google AI Overviews" } as const;
export type ResearchEngine = keyof typeof RESEARCH_ENGINES;

export const researchCost = (rows: number) => prices.llm_mentions_request + rows * prices.llm_mentions_row;
/** Questions whose AI answers name a word or link to a website, from a licensed database. Nothing has to be tracked first. */
export async function findQuestions(i: {
  find: string;
  by: "keyword" | "domain";
  engine: ResearchEngine;
  country: string;
  language: string;
  limit: number;
}): Promise<{ value: Research; costUsd: number }> {
  const target = i.by === "domain" ? { domain: i.find, search_filter: "include", search_scope: ["any"] } : { keyword: i.find, search_filter: "include", search_scope: ["any"] };
  const { result, costUsd } = await dataForSeoLive("ai_optimization/llm_mentions/search/live", {
    language_name: LANGUAGE_NAMES[i.language] ?? "English",
    location_code: location(i.country).code,
    platform: i.engine,
    target: [target],
    order_by: ["ai_search_volume,desc"],
    limit: i.limit,
  });
  const items = (Array.isArray(result?.items) ? result.items : []) as Obj[];
  const day = (v: unknown) => (v ? String(v).slice(0, 10) : null);
  return {
    costUsd,
    value: {
      total: Number(result?.total_count ?? items.length),
      questions: items.map((x) => ({
        question: String(x.question ?? "").slice(0, 500),
        volume: x.ai_search_volume === null || x.ai_search_volume === undefined ? null : Number(x.ai_search_volume),
        sources: ((x.sources ?? []) as Obj[]).flatMap((s) => {
          const url = s?.url && cleanUrl(s.url);
          return url ? [{ url, title: String(s.title ?? "").slice(0, 200), domain: hostOf(url) ?? "" }] : [];
        }),
        brands: ((x.brand_entities ?? []) as Obj[]).map((b) => String(b.title ?? "")).filter(Boolean),
        searches: ((x.fan_out_queries ?? []) as unknown[]).map(String),
        firstSeen: day(x.first_response_at),
        lastSeen: day(x.last_response_at),
      })),
    },
  };
}
export const volumeCost = (rows: number) => prices.ai_keyword_request + rows * prices.ai_keyword_row;
/** How often a phrase is likely to be asked of AI assistants in a month. The supplier models this, so it is always an estimate. */
export async function askVolumes(phrases: string[], country: string, language: string): Promise<{ value: Map<string, number>; costUsd: number }> {
  const { result, costUsd } = await dataForSeoLive("ai_optimization/ai_keyword_data/keywords_search_volume/live", {
    keywords: phrases,
    location_code: location(country).code,
    language_code: language,
  });
  const out = new Map<string, number>();
  for (const x of (result?.items ?? []) as Obj[]) if (typeof x.ai_search_volume === "number") out.set(String(x.keyword).toLowerCase(), x.ai_search_volume);
  return { value: out, costUsd };
}

export type Found = { url: string; title: string; snippet: string | null; rank: number };
export const webSearchCost = (queue: "standard" | "live") => prices.web_search[queue];
const pages = (result: Obj | null | undefined): Found[] =>
  ((result?.items ?? []) as Obj[])
    .filter((i) => i.type === "organic" && i.url)
    .map((i) => ({
      url: cleanUrl(i.url) ?? i.url,
      title: String(i.title ?? "").slice(0, 300),
      snippet: i.description ? String(i.description).slice(0, 500) : null,
      rank: Number(i.rank_absolute ?? i.rank_group ?? 0),
    }));
const searchBody = (query: string, country: string, language: string, tag?: string) => ({
  keyword: query,
  location_code: location(country).code,
  language_code: language,
  depth: 10,
  ...(tag ? { tag } : {}),
});
export async function searchWeb(query: string, country: string, language: string): Promise<{ value: Found[]; costUsd: number }> {
  const { result, costUsd } = await dataForSeoLive("serp/google/organic/live/advanced", searchBody(query, country, language));
  return { value: pages(result), costUsd };
}
/** The cheap queue: hand over searches now and collect them later. */
export async function sendSearches(list: { id: string; query: string; country: string; language: string }[]): Promise<{ id: string; taskId: string | null; error: string | null; costUsd: number }[]> {
  const r = await dataForSeo(
    "serp/google/organic/task_post",
    list.map((x) => searchBody(x.query, x.country, x.language, x.id)),
  );
  return list.map((x, i) => {
    const t = r.tasks?.[i];
    return t?.status_code === 20100 ? { id: x.id, taskId: t.id, error: null, costUsd: t.cost ?? 0 } : { id: x.id, taskId: null, error: `${t?.status_code} ${t?.status_message}`, costUsd: 0 };
  });
}
export async function collectSearch(taskId: string): Promise<{ state: "waiting" } | { state: "done"; found: Found[] } | { state: "failed"; error: string }> {
  const t = (await dataForSeo(`serp/google/organic/task_get/advanced/${taskId}`)).tasks?.[0];
  if ([40601, 40602, 20100].includes(t?.status_code)) return { state: "waiting" };
  if (t?.status_code === 40102) return { state: "done", found: [] };
  if (t?.status_code !== 20000) return { state: "failed", error: `${t?.status_code} ${t?.status_message}` };
  return { state: "done", found: pages(t.result?.[0]) };
}
