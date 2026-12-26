/**
 * Alugence edge pages: gives AI crawlers a cleaner copy of the same page.
 * Copyright Alugence. For use with an Alugence AI Visibility account.
 *
 * People always get your normal page. So does everything else unless its name is in AI_AGENTS.
 * If anything goes wrong, or takes longer than WAIT_MS, the normal page is served.
 *
 * Variables to set in Cloudflare:
 *   ALUGENCE_KEY   (secret) the key from Site, Pages for AI crawlers
 *   ALUGENCE_API   (text)   https://app.alugence.ai/api/edge
 */
const AI_AGENTS = /\b(GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-User|Claude-SearchBot|PerplexityBot|Perplexity-User|MistralAI-User|DuckAssistBot|Meta-ExternalFetcher)\b/i;
const WAIT_MS = 1500;
const KEEP_SECONDS = 300;

export default {
  async fetch(request, env, ctx) {
    // If this script fails for any reason, Cloudflare sends the visitor straight to your site.
    if (ctx?.passThroughOnException) ctx.passThroughOnException();
    if (request.method !== "GET" || !AI_AGENTS.test(request.headers.get("user-agent") || "")) return fetch(request);
    const copy = await agentCopy(request, env, ctx).catch(() => null);
    return copy || fetch(request);
  },
};

async function agentCopy(request, env, ctx) {
  if (!env.ALUGENCE_KEY || !env.ALUGENCE_API) return null;
  const url = new URL(request.url);
  if (/\.[a-z0-9]{2,5}$/i.test(url.pathname) && !/\.(html?|php|aspx?)$/i.test(url.pathname)) return null;
  const ask = new Request(`${env.ALUGENCE_API}?url=${encodeURIComponent(url.origin + url.pathname + url.search)}`);
  const store = typeof caches === "undefined" ? null : caches.default;
  let reply = store ? await store.match(ask) : undefined;
  if (!reply) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), WAIT_MS);
    try {
      reply = await fetch(ask.url, { headers: { authorization: `Bearer ${env.ALUGENCE_KEY}` }, signal: stop.signal });
      if (reply.status !== 200 && reply.status !== 204) return null;
      const body = await reply.text();
      reply = new Response(reply.status === 200 ? body : "", {
        headers: { "x-found": reply.status === 200 ? "yes" : "no", "x-alugence-version": reply.headers.get("x-alugence-version") || "", "cache-control": `max-age=${KEEP_SECONDS}` },
      });
    } finally {
      clearTimeout(timer);
    }
    if (store) ctx.waitUntil(store.put(ask, reply.clone()));
  }
  if (reply.headers.get("x-found") !== "yes") return null;
  return new Response(await reply.text(), {
    headers: { "content-type": "text/html; charset=utf-8", "x-alugence-version": reply.headers.get("x-alugence-version") || "", vary: "User-Agent", "cache-control": "private, max-age=0" },
  });
}
