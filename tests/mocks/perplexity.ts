import type { IncomingMessage, ServerResponse } from "node:http";
import { dfs } from "./dataforseo";
import { makeAnswer } from "./world";

export function handlePerplexity(req: IncomingMessage, res: ServerResponse, url: URL, body: string): boolean {
  if (url.pathname !== "/v1/agent") return false;
  if (!req.headers.authorization?.startsWith("Bearer ")) {
    res.writeHead(401).end("{}");
    return true;
  }
  const input = JSON.parse(body);
  const o = dfs.override?.(input.input, "perplexity");
  if (o === "fail") {
    res.writeHead(500).end("{}");
    return true;
  }
  const a = { ...makeAnswer(input.input, "perplexity", dfs.day ?? new Date().toISOString().slice(0, 10), dfs.strength), ...(o && o !== "none" ? o : {}) };
  const results = a.citations.map((c, i) => ({ id: i + 1, url: c.url, title: c.title }));
  res.writeHead(200, { "content-type": "application/json" }).end(
    JSON.stringify({
      id: "resp_mock",
      model: "mock/answer-model",
      effort: input.effort,
      status: "completed",
      output: [
        { type: "search_results", queries: a.fanout, results: [...results, { id: 99, url: "https://unused.example/", title: "Not used in the answer" }] },
        { type: "message", role: "assistant", content: [{ type: "output_text", text: `${a.markdown} ${results.map((r) => `[${r.id}]`).join("")}`, annotations: [] }] },
      ],
      usage: { cost: { currency: "USD", total_cost: 0.0049 }, input_tokens: 900, output_tokens: 250 },
    }),
  );
  return true;
}
