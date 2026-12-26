import type { IncomingMessage, ServerResponse } from "node:http";
import { dfs } from "./dataforseo";
import { makeAnswer } from "./world";

type Obj = Record<string, any>;
const ENGINE: Record<string, string> = { gd_m7aof0k82r803d5bjm: "chatgpt", gd_mbz66arm2mf9cu856y: "gemini", gd_mcswdt6z2elth3zqr2: "ai_mode" };
/** Shapes follow Bright Data's public documentation. Nobody has compared them with a real reply yet. */
export const bright = { calls: [] as string[], waits: 1, snapshots: new Map<string, { engine: string; prompt: string; country: string; waits: number }>() };
const made = (prompt: string, engine: string) => makeAnswer(prompt, engine, dfs.day ?? new Date().toISOString().slice(0, 10), dfs.strength);
function record(x: { engine: string; prompt: string; country: string }): Obj {
  if (dfs.override?.(x.prompt, x.engine) === "fail") return { error: "Crawl failed after multiple attempts", error_code: "crawl_failed", input: { prompt: x.prompt } };
  const a = made(x.prompt, x.engine);
  return {
    prompt: x.prompt,
    answer_text: a.markdown.replace(/[*#]/g, ""),
    answer_text_markdown: a.markdown,
    citations: a.citations.map((c) => ({ ...c, description: "" })),
    country: x.country,
    timestamp: new Date().toISOString(),
  };
}
export function handleBrightData(req: IncomingMessage, res: ServerResponse, url: URL, body: string): boolean {
  if (!url.pathname.startsWith("/datasets/v3/") && url.pathname !== "/request") return false;
  const send = (status: number, o: unknown) => {
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(o));
    return true;
  };
  if (!req.headers.authorization?.startsWith("Bearer ")) return send(401, { error: "Invalid token" });
  bright.calls.push(url.pathname);
  if (url.pathname === "/request") {
    const q = new URL(JSON.parse(body).url).searchParams;
    const a = made(q.get("q") ?? "", "ai_overviews");
    return send(200, {
      general: { query: q.get("q") },
      organic: [],
      ...(a.shown ? { ai_overview: { texts: [{ type: "paragraph", snippet: a.markdown }], references: a.citations.map((c) => ({ href: c.url, title: c.title })) } } : {}),
    });
  }
  if (url.pathname.startsWith("/datasets/v3/snapshot/")) {
    const s = bright.snapshots.get(url.pathname.split("/").pop() as string);
    if (!s) return send(404, { error: "Snapshot not found" });
    return s.waits-- > 0 ? send(202, { status: "running", message: "Snapshot is not ready yet, try again in 30s" }) : send(200, [record(s)]);
  }
  const [i] = JSON.parse(body) as Obj[];
  const engine = ENGINE[url.searchParams.get("dataset_id") ?? ""];
  if (!engine || !i?.prompt || !i.url) return send(400, { error: "Validation failed" });
  const job = { engine, prompt: i.prompt, country: i.country, waits: bright.waits };
  if (url.pathname.endsWith("/scrape") && !i.prompt.startsWith("slow")) return send(200, [record(job)]);
  const id = `s_mock${bright.snapshots.size}`;
  bright.snapshots.set(id, job);
  return send(url.pathname.endsWith("/scrape") ? 202 : 200, { snapshot_id: id });
}
