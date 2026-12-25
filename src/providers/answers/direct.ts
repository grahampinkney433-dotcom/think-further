import Anthropic from "@anthropic-ai/sdk";
import { location, providers } from "@/lib/config";
import { cleanUrl, hostOf } from "@/lib/domains";
import { endpoint } from "@/lib/endpoints";
import { optional } from "@/lib/env";
import { ProviderError, pool, requestJson } from "@/lib/http";
import { plainText } from "@/lib/text";
import type { Answer, AnswerProvider, AnswerRequest, Cited } from "./types";

type Obj = Record<string, any>;
const cityOf = (r: AnswerRequest) => r.city?.split(",")[0] ?? null;
const cited = (list: { url?: string; title?: string }[]): Cited[] => {
  const seen = new Set<string>();
  const out: Cited[] = [];
  for (const c of list) {
    const url = c.url && cleanUrl(c.url);
    if (url && !seen.has(url)) out.push({ url, title: c.title || hostOf(url) || "", position: out.length + 1 });
    if (url) seen.add(url);
  }
  return out;
};
const answer = (r: AnswerRequest, x: Pick<Answer, "markdown" | "citations" | "fanout" | "model">): Answer => ({
  engine: r.engine,
  surface: "API",
  country: r.country,
  language: r.language,
  answeredAt: new Date().toISOString(),
  text: plainText(x.markdown),
  products: [],
  ads: [],
  places: [],
  features: ["web_search"],
  hasAnswer: Boolean(x.markdown.trim()),
  costUsd: 0,
  ...x,
});

/** Engines with an official API answer at once, so there is nothing to poll. */
function direct(
  id: string,
  ready: () => boolean,
  fanout: boolean,
  budget: number,
  ask: (r: AnswerRequest) => Promise<{ raw: Obj; costUsd: number }>,
  normalise: AnswerProvider["normalise"],
): AnswerProvider {
  return {
    id,
    ready,
    normalise,
    capabilities: () => ({ surface: "API", queues: ["standard", "live"], city: true, citations: true, fanout, products: false, ads: false }),
    estimateCost: () => budget,
    poll: async () => ({ state: "failed", error: "This engine answers at once", retry: false }),
    submit: (requests) =>
      pool(requests, 6, async (r) => {
        let costUsd = 0;
        try {
          const got = await ask(r);
          costUsd = got.costUsd;
          const a = normalise(r.engine, got.raw, r);
          return a.hasAnswer ? { tag: r.tag, costUsd, answer: { ...a, costUsd } } : { tag: r.tag, costUsd, error: "The answer was empty", retry: true };
        } catch (e) {
          return { tag: r.tag, costUsd: (e as { costUsd?: number }).costUsd ?? costUsd, error: (e as Error).message, retry: !(e instanceof ProviderError) || e.retryable };
        }
      }),
  };
}

const px = providers.perplexity;
export const perplexity = direct(
  "perplexity",
  () => Boolean(optional("PERPLEXITY_API_KEY")),
  true,
  px.budgetPerAnswer,
  async (r) => {
    const raw = await requestJson<Obj>("Perplexity", `${endpoint("perplexity")}/v1/agent`, {
      headers: { authorization: `Bearer ${optional("PERPLEXITY_API_KEY")}` },
      timeoutMs: 90_000,
      body: {
        effort: px.effort,
        input: r.prompt,
        instructions: "Cite your sources inline using bracketed markers, one source per bracket, like [1][2].",
        max_output_tokens: px.maxOutputTokens,
        tools: [{ type: "web_search", search_type: px.searchType, user_location: { country: r.country, ...(r.city ? { city: cityOf(r) } : {}) } }],
      },
    });
    return { raw, costUsd: Number(raw.usage?.cost?.total_cost ?? px.budgetPerAnswer) };
  },
  (_engine, raw, r) => {
    if (raw.status && raw.status !== "completed") throw new ProviderError("Perplexity", `status ${raw.status}`, 0, true);
    const out = (raw.output ?? []) as Obj[];
    const markdown = out
      .filter((o) => o.type === "message")
      .flatMap((o) => o.content ?? [])
      .filter((c: Obj) => c.type === "output_text")
      .map((c: Obj) => c.text)
      .join("\n\n");
    const results = new Map<string, Obj>(
      out
        .filter((o) => o.type === "search_results")
        .flatMap((o) => o.results ?? [])
        .map((x: Obj) => [String(x.id), x]),
    );
    const used = [...markdown.matchAll(/\[(\d+)\]/g)].map((m) => results.get(m[1])).filter((x): x is Obj => Boolean(x));
    return answer(r, {
      markdown,
      citations: cited(used),
      fanout: [
        ...new Set(
          out
            .filter((o) => o.type === "search_results")
            .flatMap((o) => o.queries ?? [])
            .map(String),
        ),
      ],
      model: raw.model ?? null,
    });
  },
);

const cl = providers.claude;
export const claude = direct(
  "claude",
  () => Boolean(optional("ANSWERS_CLAUDE_API_KEY") && optional("ANSWERS_CLAUDE_MODEL")),
  true,
  cl.budgetPerAnswer,
  async (r) => {
    const client = new Anthropic({ apiKey: optional("ANSWERS_CLAUDE_API_KEY"), baseURL: endpoint("claude"), maxRetries: 1, timeout: 120_000 });
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: r.prompt }];
    const content: Obj[] = [];
    let costUsd = 0,
      model: string | null = null;
    for (let turn = 0; turn < 3; turn++) {
      const m = await client.messages.create({
        model: optional("ANSWERS_CLAUDE_MODEL") as string,
        max_tokens: cl.maxOutputTokens,
        messages,
        tools: [
          {
            type: "web_search_20260318",
            name: "web_search",
            max_uses: cl.maxSearches,
            user_location: { type: "approximate", country: r.country, ...(r.city ? { city: cityOf(r) as string } : {}) },
          } as never,
        ],
      });
      const u = m.usage;
      costUsd +=
        ((u.input_tokens + (u.cache_creation_input_tokens ?? 0)) * cl.inputPerMTok + u.output_tokens * cl.outputPerMTok) / 1e6 +
        ((u.server_tool_use?.web_search_requests ?? 0) * cl.searchPer1000) / 1000;
      content.push(...(m.content as Obj[]));
      model = m.model;
      if (m.stop_reason === "refusal") throw Object.assign(new ProviderError("Claude", "declined to answer", 0, false), { costUsd });
      if (m.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: m.content as never });
    }
    return { raw: { content, model }, costUsd };
  },
  (_engine, raw, r) => {
    const blocks = raw.content as Obj[];
    // Text before the last search is the model thinking aloud, not the answer.
    const last = blocks.findLastIndex((b) => b.type === "web_search_tool_result");
    const said = blocks.slice(last + 1).filter((b) => b.type === "text");
    return answer(r, {
      markdown: said.map((b) => b.text).join(""),
      citations: cited(said.flatMap((b) => b.citations ?? [])),
      fanout: blocks.filter((b) => b.type === "server_tool_use" && b.input?.query).map((b) => String(b.input.query)),
      model: raw.model,
    });
  },
);

const gk = providers.grok;
export const grok = direct(
  "grok",
  () => Boolean(optional("XAI_API_KEY") && optional("XAI_MODEL")),
  false,
  gk.budgetPerAnswer,
  async (r) => {
    const raw = await requestJson<Obj>("Grok", `${endpoint("grok")}/v1/responses`, {
      headers: { authorization: `Bearer ${optional("XAI_API_KEY")}` },
      timeoutMs: 120_000,
      body: {
        model: optional("XAI_MODEL"),
        max_output_tokens: gk.maxOutputTokens,
        input: [{ role: "user", content: `${r.prompt}${r.city ? `\n\n(I am in ${cityOf(r)}, ${location(r.country).name}.)` : ""}` }],
        tools: [{ type: "web_search" }],
      },
    });
    const ticks = Number(raw.usage?.cost_in_usd_ticks);
    return { raw, costUsd: Number.isFinite(ticks) && ticks > 0 ? ticks / 1e10 : gk.budgetPerAnswer };
  },
  (_engine, raw, r) => {
    const parts = ((raw.output ?? []) as Obj[])
      .filter((o) => o.type === "message")
      .flatMap((o) => o.content ?? [])
      .filter((c: Obj) => c.type === "output_text");
    return answer(r, {
      markdown: parts.map((c: Obj) => c.text).join("\n\n"),
      citations: cited(parts.flatMap((c: Obj) => c.annotations ?? []).filter((a: Obj) => a.type === "url_citation")),
      fanout: [],
      model: raw.model ?? null,
    });
  },
);
