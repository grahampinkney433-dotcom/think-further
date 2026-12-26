import { location, providers, sources } from "@/lib/config";
import { cleanUrl, hostOf } from "@/lib/domains";
import { endpoint } from "@/lib/endpoints";
import { optional } from "@/lib/env";
import { ProviderError, pool, requestJson } from "@/lib/http";
import { plainText } from "@/lib/text";
import type { Answer, AnswerProvider, AnswerRequest, Cited, Polled, Queue, ShownAd, ShownPlace, ShownProduct, Submitted, Thread } from "./types";

type Obj = Record<string, any>;
const PATHS: Record<string, string> = {
  chatgpt: "ai_optimization/chat_gpt/llm_scraper",
  gemini: "ai_optimization/gemini/llm_scraper",
  ai_mode: "serp/google/ai_mode",
  ai_overviews: "serp/google/organic",
};
/** Codes that mean "keep waiting" and "ask again". Everything else at 40000 or above is final. */
const WAITING = [40601, 40602, 20100];
const RETRY = [40103, 40107, 40202, 40209, 50000, 50100, 50301, 50303, 50401, 50402];

const auth = () => `Basic ${Buffer.from(`${optional("DATAFORSEO_LOGIN")}:${optional("DATAFORSEO_PASSWORD")}`).toString("base64")}`;
export const dataForSeoReady = () => Boolean(optional("DATAFORSEO_LOGIN") && optional("DATAFORSEO_PASSWORD"));
export async function dataForSeo(path: string, body?: unknown, timeoutMs = 60_000): Promise<Obj> {
  const r = await requestJson<Obj>("DataForSEO", `${endpoint("dataforseo")}/v3/${path}`, { headers: { authorization: auth() }, body, timeoutMs });
  if (r?.status_code !== 20000) throw new ProviderError("DataForSEO", `${r?.status_code} ${r?.status_message}`, r?.status_code ?? 0, r?.status_code >= 50000);
  return r;
}
/** For lookups that answer straight away. Returns the first result and what it cost. */
export async function dataForSeoLive(path: string, body: Obj): Promise<{ result: Obj | null; costUsd: number }> {
  const r = await dataForSeo(path, [body], 125_000);
  const t = r.tasks?.[0];
  if (!t || (t.status_code !== 20000 && t.status_code !== 40102))
    throw Object.assign(new ProviderError("DataForSEO", `${t?.status_code} ${t?.status_message}`, t?.status_code ?? 0, true), { costUsd: t?.cost ?? 0 });
  return { result: t.result?.[0] ?? null, costUsd: t.cost ?? r.cost ?? 0 };
}
/** City and region names the engines accept, such as "Leeds,England,United Kingdom". The list is free. */
export async function placesIn(country: string): Promise<string[]> {
  const r = await dataForSeo(`serp/google/locations/${country.toLowerCase()}`);
  return ((r.tasks?.[0]?.result ?? []) as Obj[]).filter((x) => ["City", "Region", "County", "State", "Municipality", "Borough"].includes(x.location_type)).map((x) => x.location_name);
}

function taskBody(r: AnswerRequest): Obj {
  const body: Obj = { keyword: r.prompt, language_code: r.language, tag: r.tag };
  if (r.city) body.location_name = r.city;
  else body.location_code = location(r.country).code;
  if (r.engine === "ai_overviews") Object.assign(body, { load_async_ai_overview: true, depth: 10 });
  return body;
}
const cite = (list: Obj[] | null | undefined): Cited[] => {
  const seen = new Set<string>();
  const out: Cited[] = [];
  for (const s of list ?? []) {
    const url = s?.url && cleanUrl(s.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, title: String(s.title ?? s.source ?? hostOf(url) ?? ""), position: out.length + 1 });
  }
  return out;
};
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v : []);
const markdownOf = (i: Obj): string =>
  i.markdown ||
  list(i.items)
    .map((x) => x.markdown || x.text || "")
    .filter(Boolean)
    .join("\n\n");
/** Which forum or video site an address belongs to, or null. */
export const channelOf = (url: string): Thread["channel"] | null => {
  const h = hostOf(url) ?? "";
  const on = (d: string) => h === d || h.endsWith(`.${d}`);
  if (on("reddit.com")) return "reddit";
  if (on("youtube.com") || on("youtu.be")) return "youtube";
  if (on("tiktok.com")) return "tiktok";
  if (on("quora.com")) return "quora";
  return sources.forum.some(on) ? "forum" : null;
};
/** Forum and video pages among the normal results, and in Google's own "Discussions and forums" box. */
export function threadsIn(items: Obj[]): Thread[] {
  const out = new Map<string, Thread>();
  for (const i of items)
    for (const x of i.type === "organic" ? [i] : ["discussions_and_forums", "perspectives", "video", "short_videos"].includes(i.type) ? list(i.items) : []) {
      const url = x?.url && cleanUrl(x.url);
      const channel = url && channelOf(url);
      if (url && channel && !out.has(url))
        out.set(url, {
          url,
          channel,
          title: String(x.title ?? "").slice(0, 300),
          snippet: x.description ? String(x.description).slice(0, 500) : null,
          rank: Number(i.rank_absolute ?? i.rank_group ?? 0),
        });
    }
  return [...out.values()].slice(0, 20);
}
const when = (v: unknown): string => {
  const d = new Date(
    String(v ?? "")
      .replace(/ ([+-]\d{2}:\d{2})$/, "$1")
      .replace(" ", "T"),
  );
  return (Number.isNaN(d.getTime()) ? new Date() : d).toISOString();
};

export const dataforseo: AnswerProvider = {
  id: "dataforseo",
  ready: dataForSeoReady,
  capabilities: (engine) => ({
    surface: "Interface",
    queues: ["standard", "live"],
    city: true,
    citations: true,
    fanout: engine === "chatgpt",
    products: engine === "chatgpt",
    ads: engine === "chatgpt",
  }),
  estimateCost: (engine, queue) => (providers.dataforseo.prices as Obj)[engine][queue],

  async submit(requests: AnswerRequest[], queue: Queue): Promise<Submitted[]> {
    if (queue === "live")
      return pool(requests, 4, async (r) => {
        try {
          const t = (await dataForSeo(`${PATHS[r.engine]}/live/advanced`, [taskBody(r)], 125_000)).tasks?.[0];
          const p = readTask(r, t);
          const costUsd = t?.cost ?? 0;
          if (p.state === "done") return { tag: r.tag, costUsd, answer: { ...p.answer, costUsd } };
          return { tag: r.tag, costUsd, error: p.state === "failed" ? p.error : "No answer in time", retry: true };
        } catch (e) {
          return { tag: r.tag, costUsd: 0, error: (e as Error).message, retry: true };
        }
      });
    const out: Submitted[] = [];
    for (const engine of new Set(requests.map((r) => r.engine))) {
      const mine = requests.filter((r) => r.engine === engine);
      for (let i = 0; i < mine.length; i += providers.dataforseo.maxTasksPerPost) {
        const batch = mine.slice(i, i + providers.dataforseo.maxTasksPerPost);
        try {
          const tasks = list((await dataForSeo(`${PATHS[engine]}/task_post`, batch.map(taskBody))).tasks);
          batch.forEach((r, k) => {
            const t = tasks[k];
            out.push(
              t?.status_code === 20100
                ? { tag: r.tag, taskId: t.id, costUsd: t.cost ?? this.estimateCost(engine, "standard") }
                : { tag: r.tag, costUsd: 0, error: `${t?.status_code} ${t?.status_message}`, retry: !t || RETRY.includes(t.status_code) },
            );
          });
        } catch (e) {
          // The post itself failed, so nothing was created and nothing was charged.
          for (const r of batch) out.push({ tag: r.tag, costUsd: 0, error: (e as Error).message, retry: !(e instanceof ProviderError) || e.retryable });
        }
      }
    }
    return out;
  },

  async poll(engine, taskId, request) {
    return readTask(request, (await dataForSeo(`${PATHS[engine]}/task_get/advanced/${taskId}`)).tasks?.[0]);
  },

  normalise(engine, raw: Obj, request): Answer {
    const items = list(raw.items);
    const base = { engine, surface: "Interface" as const, model: raw.model ?? null, country: request.country, language: request.language, answeredAt: when(raw.datetime), costUsd: 0 };
    if (engine === "ai_mode" || engine === "ai_overviews") {
      const o = items.find((i) => i.type === "ai_overview");
      const markdown = o ? markdownOf(o) : "";
      if (o && !markdown) throw new ProviderError("DataForSEO", "The AI Overview did not finish loading", 0, true);
      return {
        ...base,
        markdown,
        text: plainText(markdown),
        citations: cite(o?.references),
        fanout: [],
        products: [],
        ads: [],
        places: [],
        threads: engine === "ai_overviews" ? threadsIn(items) : [],
        features: [...new Set(items.map((i) => String(i.type)))],
        hasAnswer: Boolean(markdown),
      };
    }
    const markdown = String(raw.markdown || items.map(markdownOf).filter(Boolean).join("\n\n"));
    const group = (type: string) => items.filter((i) => i.type === type).flatMap((i) => list(i.items));
    const products: ShownProduct[] = group("chat_gpt_products").map((x, i) => ({
      title: String(x.title ?? ""),
      position: i + 1,
      price: typeof x.price === "number" ? x.price : Number.parseFloat(String(x.price ?? "").replace(/[^\d.]/g, "")) || null,
      currency: x.currency ?? null,
      merchant: x.merchants ?? x.domain ?? null,
      url: x.url ? cleanUrl(x.url) : null,
      query: list(x.product_ids)[0]?.query ?? null,
    }));
    const ads: ShownAd[] = items
      .filter((i) => i.type === "chat_gpt_ad")
      .map((x) => ({
        title: String(x.title ?? ""),
        snippet: x.snippet ?? null,
        url: x.url ? cleanUrl(x.url) : null,
        domain: x.domain ?? (x.url ? hostOf(x.url) : null),
        advertiser: x.advertiser?.name ?? null,
        shown: x.is_rendered !== false,
      }));
    const places: ShownPlace[] = group("chat_gpt_local_businesses").map((x, i) => ({
      name: String(x.title ?? ""),
      position: i + 1,
      address: x.address ?? null,
      rating: x.rating?.value ?? null,
      url: x.url ? cleanUrl(x.url) : null,
    }));
    return {
      ...base,
      markdown,
      text: plainText(markdown),
      citations: cite(raw.sources),
      fanout: list(raw.fan_out_queries).map(String),
      products,
      ads,
      places,
      features: [...new Set(items.map((i) => String(i.type)))],
      hasAnswer: Boolean(markdown.trim()),
    };
  },
};

function readTask(request: AnswerRequest, t: Obj | undefined): Polled {
  if (!t) return { state: "failed", error: "Empty reply", retry: true };
  if (WAITING.includes(t.status_code)) return { state: "waiting" };
  if (t.status_code === 40102) return { state: "done", answer: dataforseo.normalise(request.engine, { items: [] }, request) };
  if (t.status_code !== 20000 || !t.result?.[0]) return { state: "failed", error: `${t.status_code} ${t.status_message}`, retry: RETRY.includes(t.status_code) };
  try {
    const answer = dataforseo.normalise(request.engine, t.result[0], request);
    // An assistant that says nothing is a fault. Only AI Overviews can truly be absent.
    if (!answer.hasAnswer && request.engine !== "ai_overviews" && request.engine !== "ai_mode") return { state: "failed", error: "The answer was empty", retry: true };
    return { state: "done", answer };
  } catch (e) {
    return { state: "failed", error: (e as Error).message, retry: true };
  }
}
