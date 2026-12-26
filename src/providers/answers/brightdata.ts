import { location, providers } from "@/lib/config";
import { cleanUrl, hostOf } from "@/lib/domains";
import { endpoint } from "@/lib/endpoints";
import { optional } from "@/lib/env";
import { ProviderError, pool, requestJson, sleep } from "@/lib/http";
import { plainText } from "@/lib/text";
import type { Answer, AnswerProvider, AnswerRequest, Cited, Polled, Submitted } from "./types";

type Obj = Record<string, any>;
/**
 * The backup for DataForSEO, off in config/providers.json. ChatGPT, Gemini and AI Mode come from its scraper library, which
 * works through a "snapshot" we collect later. AI Overviews come from its search API, which answers on the spot.
 * Built from its public documentation and not yet run against a real account, so the reader accepts every field name the docs use.
 */
const set = providers.brightdata;
const auth = () => ({ authorization: `Bearer ${optional("BRIGHTDATA_API_KEY")}` });
const call = (path: string, body?: unknown, timeoutMs = 75_000) => requestJson<any>("Bright Data", `${endpoint("brightdata")}${path}`, { headers: auth(), body, timeoutMs });
const input = (r: AnswerRequest): Obj => ({ url: (set.pages as Obj)[r.engine], prompt: r.prompt, country: r.country });
const dataset = (engine: string): string => (set.datasets as Obj)[engine];

function cite(list: unknown): Cited[] {
  const out = new Map<string, Cited>();
  for (const s of Array.isArray(list) ? list : []) {
    const url = cleanUrl(String(typeof s === "string" ? s : (s?.url ?? s?.href ?? s?.link ?? "")));
    if (url && !out.has(url)) out.set(url, { url, title: String(s?.title ?? s?.source ?? hostOf(url) ?? ""), position: out.size + 1 });
  }
  return [...out.values()];
}
const overviewText = (o: Obj | string | undefined): string => {
  if (!o || typeof o === "string") return o ?? "";
  const parts = (v: unknown): string[] =>
    Array.isArray(v) ? v.flatMap(parts) : typeof v === "string" ? [v] : v && typeof v === "object" ? [(v as Obj).text ?? (v as Obj).snippet, (v as Obj).list].flatMap(parts) : [];
  return parts(o.texts ?? o.text).join("\n\n");
};

/** A record arrives as a list with one item. Anything else means the work is still going on. */
function readRecord(r: AnswerRequest, raw: unknown): Polled {
  if (!Array.isArray(raw)) return (raw as Obj)?.status === "failed" ? { state: "failed", error: "Bright Data could not collect it", retry: true } : { state: "waiting" };
  const rec = raw[0] as Obj | undefined;
  if (!rec || rec.error || rec.error_code) return { state: "failed", error: String(rec?.error ?? rec?.error_code ?? "Empty reply").slice(0, 300), retry: true };
  const answer = brightdata.normalise(r.engine, rec, r);
  if (!answer.hasAnswer && r.engine !== "ai_mode") return { state: "failed", error: "The answer was empty", retry: true };
  return { state: "done", answer: { ...answer, costUsd: set.pricePerAnswer } };
}
async function overview(r: AnswerRequest): Promise<Submitted> {
  const q = new URLSearchParams({ q: r.prompt, gl: r.country.toLowerCase(), hl: r.language, brd_json: "1", brd_ai_overview: "2" });
  const raw = await call("/request", { zone: optional("BRIGHTDATA_SERP_ZONE"), url: `https://www.google.com/search?${q}`, format: "raw" });
  return { tag: r.tag, costUsd: set.pricePerAnswer, answer: { ...brightdata.normalise(r.engine, raw, r), costUsd: set.pricePerAnswer } };
}

export const brightdata: AnswerProvider = {
  id: "brightdata",
  ready: () => Boolean(optional("BRIGHTDATA_API_KEY") && optional("BRIGHTDATA_SERP_ZONE")),
  capabilities: () => ({ surface: "Interface", queues: ["standard", "live"], city: false, citations: true, fanout: false, products: false, ads: false }),
  estimateCost: () => set.pricePerAnswer,

  submit(requests, queue) {
    return pool(requests, queue === "live" ? 4 : set.atOnce, async (r): Promise<Submitted> => {
      // Asking from the whole country instead would change what the customer's number means.
      if (r.city) return { tag: r.tag, costUsd: 0, error: "The backup provider cannot ask from one city", retry: false };
      if (!location(r.country)) return { tag: r.tag, costUsd: 0, error: `No country ${r.country}`, retry: false };
      try {
        if (r.engine === "ai_overviews") return await overview(r);
        const body = [input(r)];
        if (queue === "standard") {
          const t = await call(`/datasets/v3/trigger?dataset_id=${dataset(r.engine)}&include_errors=true`, body);
          return t?.snapshot_id ? { tag: r.tag, taskId: t.snapshot_id, costUsd: set.pricePerAnswer } : { tag: r.tag, costUsd: 0, error: "Bright Data gave no reference", retry: true };
        }
        let raw = await call(`/datasets/v3/scrape?dataset_id=${dataset(r.engine)}&include_errors=true`, body);
        // It answers within a minute, or hands back a reference to collect.
        for (let i = 0; i < 20 && raw?.snapshot_id; i++) {
          await sleep(optional("MOCK_BASE_URL") ? 5 : 3000);
          const next = await call(`/datasets/v3/snapshot/${raw.snapshot_id}?format=json`);
          if (Array.isArray(next)) raw = next;
        }
        const p = readRecord(r, raw?.snapshot_id ? raw : Array.isArray(raw) ? raw : [raw]);
        if (p.state === "done") return { tag: r.tag, costUsd: set.pricePerAnswer, answer: p.answer };
        return { tag: r.tag, costUsd: 0, error: p.state === "failed" ? p.error : "No answer in time", retry: true };
      } catch (e) {
        return { tag: r.tag, costUsd: 0, error: (e as Error).message, retry: !(e instanceof ProviderError) || e.retryable };
      }
    });
  },
  async poll(_, taskId, request) {
    return readRecord(request, await call(`/datasets/v3/snapshot/${taskId}?format=json`));
  },

  normalise(engine, raw: Obj, request): Answer {
    const o = engine === "ai_overviews" ? (raw?.ai_overview ?? raw?.aio_text) : null;
    const markdown = String(engine === "ai_overviews" ? overviewText(o) : (raw?.answer_text_markdown ?? raw?.answer_text ?? "")).trim();
    const queries = raw?.web_search_query;
    return {
      engine,
      surface: "Interface",
      model: raw?.model ?? null,
      country: request.country,
      language: request.language,
      answeredAt: new Date(raw?.timestamp && !Number.isNaN(Date.parse(raw.timestamp)) ? raw.timestamp : Date.now()).toISOString(),
      markdown,
      text: plainText(markdown),
      citations: cite(engine === "ai_overviews" ? o?.references : (raw?.citations ?? raw?.links_attached)),
      fanout: Array.isArray(queries) ? queries.map(String) : [],
      products: [],
      ads: [],
      places: [],
      features: [],
      hasAnswer: Boolean(markdown),
      costUsd: 0,
    };
  },
};
