import type { IncomingMessage, ServerResponse } from "node:http";
import { type MadeAnswer, makeAnswer, rng, WORLD } from "./world";

type Obj = Record<string, any>;
type Task = { id: string; kind: string; body: Obj; readyAt: number; handed: boolean };
/** Test controls. `override` replaces the generated answer; `fail` makes tasks error. Shapes follow DataForSEO's public reference. */
export const dfs = {
  tasks: new Map<string, Task>(),
  posts: [] as { path: string; count: number }[],
  delayMs: 0,
  strength: 0.45,
  day: null as string | null,
  model: "mock-model-1",
  override: null as null | ((prompt: string, engine: string) => Partial<MadeAnswer> | "fail" | "none" | null),
};
let n = 0;
const envelope = (tasks: Obj[]) => ({
  version: "0.1.mock",
  status_code: 20000,
  status_message: "Ok.",
  cost: tasks.reduce((s, t) => s + (t.cost ?? 0), 0),
  tasks_count: tasks.length,
  tasks_error: tasks.filter((t) => t.status_code >= 40000).length,
  tasks,
});
const ENGINE: Record<string, string> = {
  "ai_optimization/chat_gpt/llm_scraper": "chatgpt",
  "ai_optimization/gemini/llm_scraper": "gemini",
  "serp/google/ai_mode": "ai_mode",
  "serp/google/organic": "ai_overviews",
};
const today = () => dfs.day ?? new Date().toISOString().slice(0, 10);

/** A plain search for a name on one website. The third result is a near miss that never names it. */
function serpFor(q: string): Obj {
  const site = q.match(/(?<!-)site:(\S+)/)?.[1] ?? "coffeeforum.example";
  const term = q.match(/"([^"]+)"/)?.[1] ?? q;
  return {
    keyword: q,
    items: [1, 2, 3].map((i) => ({
      type: "organic",
      rank_group: i,
      rank_absolute: i,
      url: `https://www.${site}/example/${i}-${encodeURIComponent(term.toLowerCase().replace(/ /g, "-"))}`,
      domain: site,
      title: i === 3 ? "Something else entirely" : `${term}: ${i === 1 ? "is it worth it?" : "my honest review"}`,
      description: i === 3 ? "A page about tea." : `People talk about ${term} here.`,
    })),
  };
}
function result(kind: string, body: Obj): Obj | "fail" | "none" {
  const engine = ENGINE[kind];
  if (/^".+" -?site:/.test(body.keyword)) return serpFor(body.keyword);
  const o = dfs.override?.(body.keyword, engine);
  if (o === "fail") return "fail";
  const a = { ...makeAnswer(body.keyword, engine, today(), dfs.strength), ...(o && o !== "none" ? o : {}) };
  if (o === "none") a.shown = false;
  const host = (u: string) => new URL(u).hostname;
  const when = `${today()} 06:00:00 +00:00`;
  if (engine === "chatgpt" || engine === "gemini") {
    const p = engine === "chatgpt" ? "chat_gpt" : "gemini";
    const sources = a.citations.map((c) => ({ type: `${p}_source`, title: c.title, snippet: "", domain: host(c.url), url: `${c.url}?utm_source=chatgpt.com`, source_name: host(c.url) }));
    const items: Obj[] = [{ type: `${p}_text`, rank_group: 1, rank_absolute: 1, markdown: a.markdown, sources }];
    if (a.products.length)
      items.push({
        type: "chat_gpt_products",
        items: a.products.map((x) => ({
          type: "chat_gpt_products_element",
          title: x.title,
          price: x.price,
          currency: x.currency,
          url: x.url,
          domain: host(x.url),
          merchants: x.merchant,
          product_ids: [{ type: "chat_gpt_google_shopping_product", query: `${body.keyword} price` }],
        })),
      });
    if (a.places.length)
      items.push({
        type: "chat_gpt_local_businesses",
        items: a.places.map((x) => ({
          type: "chat_gpt_local_businesses_element",
          title: x.title,
          address: x.address,
          url: x.url,
          domain: host(x.url),
          rating: { value: x.rating, votes_count: 20, rating_max: 5 },
        })),
      });
    for (const x of a.ads) items.push({ type: "chat_gpt_ad", is_rendered: true, title: x.title, snippet: x.snippet, url: x.url, domain: host(x.url), advertiser: { name: x.advertiser, url: x.url } });
    return {
      keyword: body.keyword,
      location_code: body.location_code,
      language_code: body.language_code,
      model: dfs.model,
      datetime: when,
      markdown: a.markdown,
      sources,
      search_results: sources,
      fan_out_queries: engine === "chatgpt" ? a.fanout : null,
      brand_entities: [],
      item_types: items.map((i) => i.type),
      items,
    };
  }
  const references = a.citations.map((c) => ({ type: "ai_overview_reference", source: c.title, domain: host(c.url), url: c.url, title: c.title, text: "" }));
  const overview = { type: "ai_overview", rank_group: 1, markdown: a.markdown, items: [{ type: "ai_overview_element", markdown: a.markdown }], references };
  const organic = [...WORLD.sources, ...WORLD.competitors.map((c) => ({ url: `https://www.${c.domain}/shop`, title: `${c.name} shop` }))].map((s, i) => ({
    type: "organic",
    rank_group: i + 1,
    rank_absolute: i + 1,
    title: s.title,
    url: s.url,
    domain: host(s.url),
    description: `${s.title}. Mentions Old Quay Roasters and others.`,
  }));
  return {
    keyword: body.keyword,
    location_code: body.location_code,
    language_code: body.language_code,
    datetime: when,
    item_types: [],
    items: engine === "ai_mode" ? [overview] : [...(a.shown ? [overview] : []), ...organic],
  };
}

export function handleDataForSeo(req: IncomingMessage, res: ServerResponse, url: URL, body: string): boolean {
  const m = url.pathname.match(/^\/v3\/(.+)$/);
  if (!m) return false;
  const path = m[1];
  const send = (o: unknown) => {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(o));
    return true;
  };
  if (req.headers.authorization !== `Basic ${Buffer.from("mock:mock").toString("base64")}`) {
    res.writeHead(401).end("{}");
    return true;
  }
  const input = body ? (JSON.parse(body) as Obj[]) : [];
  const done = (id: string, r: Obj | "fail" | "none", cost: number): Obj =>
    r === "fail" ? { id, status_code: 40103, status_message: "Task Execution Failed.", cost: 0, result: null } : { id, status_code: 20000, status_message: "Ok.", cost, result_count: 1, result: [r] };

  if (path.startsWith("serp/google/locations/")) {
    const cities = [
      ["Leeds", "City"],
      ["London", "City"],
      ["Manchester", "City"],
      ["York", "City"],
      ["Yorkshire", "County"],
      ["LS1", "Postal Code"],
    ];
    return send(envelope([{ status_code: 20000, cost: 0, result: cities.map(([c, location_type], i) => ({ location_code: 1000 + i, location_name: `${c},England,United Kingdom`, location_type })) }]));
  }
  if (path.endsWith("/task_post")) {
    const kind = path.replace("/task_post", "");
    dfs.posts.push({ path, count: input.length });
    if (input.length > 100) return send({ status_code: 40006, status_message: "You can set no more than 100 tasks at a time.", tasks: [] });
    return send(
      envelope(
        input.map((b) => {
          const id = `mock-${++n}-${Date.now()}`;
          dfs.tasks.set(id, { id, kind, body: b, readyAt: Date.now() + dfs.delayMs, handed: false });
          return { id, status_code: 20100, status_message: "Task Created.", cost: 0.0012, data: b, result: null };
        }),
      ),
    );
  }
  const get = path.match(/^(.+)\/task_get\/advanced\/(.+)$/);
  if (get) {
    const t = dfs.tasks.get(get[2]);
    if (!t) return send(envelope([{ id: get[2], status_code: 40400, status_message: "Not Found.", result: null }]));
    if (Date.now() < t.readyAt) return send(envelope([{ id: t.id, status_code: 40602, status_message: "Task In Queue.", result: null }]));
    return send(envelope([done(t.id, result(t.kind, t.body), 0.0012)]));
  }
  const live = path.match(/^(.+)\/live\/advanced$/);
  if (live && ENGINE[live[1]]) return send(envelope([done(`live-${++n}`, result(live[1], input[0]), 0.004)]));
  if (path === "ai_optimization/ai_keyword_data/keywords_search_volume/live")
    return send(envelope([done("vol", { items: input[0].keywords.map((k: string) => ({ keyword: k, ai_search_volume: Math.round(rng(k)() * 900) * 10, ai_monthly_searches: [] })) }, 0.012)]));
  if (path === "ai_optimization/llm_mentions/search/live") {
    const target = input[0].target[0];
    const word = target.keyword ?? target.domain;
    const items = [...WORLD.prompts.slice(0, 7), "do coffee subscriptions post to flats"].map((q, i) => ({
      question: q,
      ai_search_volume: 900 - i * 80,
      sources: WORLD.sources.slice(0, 3).map((s) => ({ url: s.url, title: s.title, domain: host2(s.url) })),
      brand_entities: WORLD.competitors.slice(0, 3).map((c) => ({ title: c.name })),
      fan_out_queries: [`${q} reviews`],
      first_response_at: "2026-10-01 00:00:00 +00:00",
      last_response_at: "2026-12-20 00:00:00 +00:00",
    }));
    return send(envelope([done("mentions", { target: word, total_count: 128, items: items.slice(0, input[0].limit ?? 10) }, 0.11)]));
  }
  if (path === "serp/google/organic/live/regular" || path === "serp/google/organic/live/advanced") return send(envelope([done("serp", serpFor(String(input[0].keyword)), 0.002)]));
  return send({ status_code: 40400, status_message: `No mock for ${path}`, tasks: [] });
}
const host2 = (u: string) => new URL(u).hostname;
