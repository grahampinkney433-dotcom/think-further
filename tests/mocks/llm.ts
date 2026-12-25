import type { IncomingMessage, ServerResponse } from "node:http";
import { dfs } from "./dataforseo";
import { makeAnswer, WORLD } from "./world";

type Obj = Record<string, any>;
/** Stands in for the model. `reply` lets a test return anything, including nonsense. */
export const llm = { calls: [] as { task: string; system: string; input: string }[], reply: null as null | ((task: string, input: string) => unknown), chat: null as null | ((body: Obj) => Obj[]) };
const inside = (input: string, name: string) => input.match(new RegExp(`<untrusted name="${name}">\\n([\\s\\S]*?)\\n</untrusted>`))?.[1] ?? "";
const sentence = (text: string, name: string) =>
  text
    .split(/(?<=[.!?])\s+|\n/)
    .find((s) => s.includes(name))
    ?.replace(/^\d+\.\s*/, "")
    .trim() ?? name;

export const TASKS: Record<string, (input: string) => unknown> = {
  judge_answer: (input) => {
    const text = inside(input, "answer");
    const brands = [...input.matchAll(/^(\d+)\. (.+?)( \(ours\))?$/gm)]
      .filter((m) => input.indexOf(m[0]) < input.indexOf("<untrusted"))
      .map((m) => ({ number: Number(m[1]), name: m[2], ours: Boolean(m[3]) }));
    const judged = brands.map((b) => {
      const quote = sentence(text, b.name);
      const line = text.split("\n").find((l) => l.includes(b.name)) ?? "";
      const bad = /slow to deliver|costs more|small range/.test(line);
      return { number: b.number, sentiment: bad ? -0.4 : /good reviews|known for|roasts to order|flexible/.test(line) ? 0.6 : 0, recommended: /recommend for most/.test(line), quote };
    });
    const ours = brands.find((b) => b.ours);
    const price = ours && text.match(/([^.\n]*monthly subscription) (costs £\d+)\./);
    const line = ours ? sentence(text, ours.name) : "";
    return {
      brands: judged,
      claims: price ? [{ category: "price", subject: "monthly subscription", claim: price[2], quote: price[0].trim() }] : [],
      impressions: ours
        ? /slow to deliver/.test(line)
          ? [{ kind: "objection", label: "slow delivery", polarity: -0.5, quote: line }]
          : /costs more/.test(line)
            ? [{ kind: "objection", label: "high price", polarity: -0.4, quote: line }]
            : /freshness|posts within/.test(line)
              ? [{ kind: "attribute", label: "fresh beans", polarity: 0.7, quote: line }]
              : []
        : [],
    };
  },
  discover_brand: () => ({
    brand: WORLD.brand.name,
    aliases: WORLD.brand.aliases,
    industry: "Speciality coffee",
    summary: "An online coffee roaster that sells beans and subscriptions.",
    competitors: WORLD.competitors.map((c) => ({ name: c.name, domain: c.domain })),
    prompts: WORLD.prompts.map((text) => ({ text, topic: /subscription/.test(text) ? "Subscriptions" : /decaf|filter|espresso/.test(text) ? "Beans" : "Buying coffee" })),
  }),
  name_brands: (input) => ({
    brands: [WORLD.brand, ...WORLD.competitors]
      .map((b) => b.name)
      .filter((n) => input.includes(n))
      .sort((a, b) => input.indexOf(a) - input.indexOf(b)),
  }),
  suggest_prompts: () => ({
    prompts: [
      "best coffee beans for a moka pot",
      "which uk roaster has the freshest beans",
      "coffee subscription that lets you pause",
      "best office coffee delivery uk",
      "single origin vs blend for espresso",
    ].map((text) => ({ text, topic: "Buying coffee" })),
  }),
};
/** Fills any shape with plain values, so a new task works before it has its own reply. */
export function fill(s: Obj, key = "text", root: Obj = s): unknown {
  if (s.$ref)
    return fill(
      s.$ref
        .split("/")
        .slice(1)
        .reduce((o: Obj, k: string) => o[k], root),
      key,
      root,
    );
  if (s.anyOf) return fill(s.anyOf.find((x: Obj) => x.type !== "null") ?? s.anyOf[0], key, root);
  if (s.const !== undefined) return s.const;
  if (s.enum) return s.enum[0];
  if (s.type === "object") return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, fill(v as Obj, k, root)]));
  if (s.type === "array") return [fill(s.items, key, root), fill(s.items, key, root)];
  if (s.type === "number" || s.type === "integer") return 1;
  if (s.type === "boolean") return false;
  return `Example ${key}`;
}
export const setTask = (name: string, fn: (input: string) => unknown) => {
  TASKS[name] = fn;
};

export function handleLlm(req: IncomingMessage, res: ServerResponse, url: URL, body: string): boolean {
  const send = (status: number, o: unknown) => {
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(o));
    return true;
  };
  const today = () => dfs.day ?? new Date().toISOString().slice(0, 10);
  if (url.pathname === "/v1/responses") {
    const q = JSON.parse(body).input[0].content;
    const a = makeAnswer(q, "grok", today(), dfs.strength);
    return send(200, {
      id: "resp",
      model: "mock-grok",
      output: [
        { type: "web_search_call" },
        { type: "message", content: [{ type: "output_text", text: a.markdown, annotations: a.citations.map((c) => ({ type: "url_citation", url: c.url, title: c.title })) }] },
      ],
      usage: { cost_in_usd_ticks: 120_000_000 },
    });
  }
  if (url.pathname !== "/v1/messages" || req.method !== "POST") return false;
  const b = JSON.parse(body) as Obj;
  const message = (content: Obj[], stop = "end_turn", usage = {}) =>
    send(200, {
      id: "msg_mock",
      type: "message",
      role: "assistant",
      model: b.model,
      content,
      stop_reason: stop,
      stop_sequence: null,
      usage: { input_tokens: Math.ceil(body.length / 4), output_tokens: Math.ceil(JSON.stringify(content).length / 4), ...usage },
    });
  if (b.tools?.some((t: Obj) => t.name === "web_search" && t.type)) {
    const q = b.messages[0].content;
    const o = dfs.override?.(q, "claude");
    if (o === "fail") return message([], "refusal");
    const a = makeAnswer(q, "claude", today(), dfs.strength);
    const results = a.citations.map((c) => ({ type: "web_search_result", url: c.url, title: c.title, encrypted_content: "x", page_age: null }));
    return message(
      [
        { type: "text", text: "Let me look that up." },
        { type: "server_tool_use", id: "s1", name: "web_search", input: { query: `${q} reviews` } },
        { type: "web_search_tool_result", tool_use_id: "s1", content: results },
        { type: "text", text: a.markdown, citations: a.citations.map((c) => ({ type: "web_search_result_location", url: c.url, title: c.title, cited_text: "" })) },
      ],
      "end_turn",
      { server_tool_use: { web_search_requests: 1 } },
    );
  }
  const last = b.messages[b.messages.length - 1];
  const input = typeof last.content === "string" ? last.content : JSON.stringify(last.content);
  const task = b.output_config?.format?.schema?.title ?? "chat";
  llm.calls.push({ task, system: b.system?.[0]?.text ?? "", input });
  const custom = llm.reply?.(task, input);
  if (custom === "refusal") return message([], "refusal");
  if (typeof custom === "string") return message([{ type: "text", text: custom }]);
  if (task === "chat" && !custom) {
    const content = llm.chat?.(b) ?? [{ type: "text", text: "Here is what I found." }];
    return message(content, content.some((c) => c.type === "tool_use") ? "tool_use" : "end_turn");
  }
  return message([{ type: "text", text: JSON.stringify(custom ?? TASKS[task]?.(input) ?? fill(b.output_config.format.schema)) }]);
}
