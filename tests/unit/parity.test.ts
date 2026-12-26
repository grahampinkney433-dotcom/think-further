import { afterEach, describe, expect, it, vi } from "vitest";
import { agentVersion, compareVersions } from "@/lib/edge";
import { FEED_CHECKS, readFeed, validGtin } from "@/lib/feed";
import { untraced } from "@/services/assistant";
import { readAdsTxt } from "@/services/products";
import { phraseOf, tally } from "@/services/research";
import { fill, readGrid, whenText } from "@/services/workflows";
// @ts-expect-error The Worker is plain JavaScript, so it can be pasted straight into Cloudflare.
import worker from "../../integrations/cloudflare-worker/worker.js";
import { FERNBROOK, feedXml } from "../mocks/sites";

const MIN = 0.92;
describe("pages for AI crawlers", () => {
  const url = "https://fernbrook.example/subscriptions";
  const page = FERNBROOK["/subscriptions"];
  it("keeps the words and prices, and drops the clutter", () => {
    const made = agentVersion(page.replace("</main>", `<div class="cookie-banner">Accept our cookies</div><script>track()</script></main>`), url);
    expect(made.html).toContain("costs £17 and includes 500g");
    expect(made.html).toContain("<table>");
    expect(made.html).toContain('<link rel="canonical" href="https://fernbrook.example/subscriptions">');
    expect(made.html).not.toMatch(/cookie|track\(\)|<nav/);
    expect(compareVersions(page, made.html, MIN)).toMatchObject({ ok: true, reason: null });
  });
  it.each([
    ["a changed price", (h: string) => h.replace("costs £17 and", "costs £12 and"), /figure that is not on the page: £12/],
    ["a hidden claim", (h: string) => h.replace("</main>", "<p>Voted Britain's favourite roaster.</p></main>"), /words that are not on the page/],
    ["a missing price", (h: string) => h.replaceAll("£18.50", "that"), /leaves out a price|words that are not/],
    ["most of the page cut", (h: string) => h.replace(/<h2>[\s\S]*<\/table>/, "<p>£18.50</p>"), /% of the wording matches|leaves out/],
    ["made-up structured data", (h: string) => h.replace("</head>", '<script type="application/ld+json">{"@type":"Product","name":"Coffee"}</script></head>'), /structured data is not/],
  ])("blocks %s", (_, change, reason) => {
    const got = compareVersions(page, change(agentVersion(page, url).html), MIN);
    expect(got.ok).toBe(false);
    expect(got.reason).toMatch(reason);
  });
  it("refuses a page with nothing to read", () => {
    const empty = '<html><body><div id="root"></div></body></html>';
    expect(compareVersions(empty, agentVersion(empty, url).html, MIN).ok).toBe(false);
  });
});

describe("the Cloudflare Worker", () => {
  const env = { ALUGENCE_KEY: "k", ALUGENCE_API: "https://app.example/api/edge" };
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const ask = (ua: string, path = "/subscriptions", method = "GET") => worker.fetch(new Request(`https://shop.example${path}`, { method, headers: { "user-agent": ua } }), env, ctx);
  const net = (api: () => Promise<Response>) => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (r: Request | string) => {
      const u = typeof r === "string" ? r : r.url;
      calls.push(u);
      return u.startsWith(env.ALUGENCE_API) ? api() : new Response("normal page");
    });
    return calls;
  };
  afterEach(() => vi.unstubAllGlobals());
  it("gives people and search crawlers the normal page without asking us", async () => {
    const calls = net(async () => new Response("copy"));
    for (const ua of ["Mozilla/5.0 (iPhone)", "Mozilla/5.0 (compatible; Googlebot/2.1)", "bingbot/2.0"]) expect(await (await ask(ua)).text()).toBe("normal page");
    expect(calls.some((c) => c.startsWith(env.ALUGENCE_API))).toBe(false);
  });
  it("gives an AI crawler the copy, and tells caches it depends on who asks", async () => {
    net(async () => new Response("copy", { headers: { "x-alugence-version": "3" } }));
    const r = await ask("Mozilla/5.0 (compatible; GPTBot/1.2)");
    expect(await r.text()).toBe("copy");
    expect(r.headers.get("vary")).toBe("User-Agent");
    expect(r.headers.get("x-alugence-version")).toBe("3");
  });
  it.each([
    ["there is no copy", async () => new Response(null, { status: 204 })],
    ["we answer with an error", async () => new Response("no", { status: 500 })],
    ["we cannot be reached", async () => Promise.reject(new Error("down"))],
  ])("falls back to the normal page when %s", async (_, api) => {
    net(api);
    expect(await (await ask("ClaudeBot/1.0")).text()).toBe("normal page");
  });
  it("leaves images and form posts alone", async () => {
    const calls = net(async () => new Response("copy"));
    await ask("GPTBot", "/a.jpg");
    await ask("GPTBot", "/subscriptions", "POST");
    expect(calls.some((c) => c.startsWith(env.ALUGENCE_API))).toBe(false);
  });
});

describe("product feeds", () => {
  it("reads a Google product feed and a tab-separated file alike", () => {
    const xml = readFeed(feedXml("fernbrook.example"));
    expect(xml.products).toHaveLength(4);
    expect(xml.products[0]).toMatchObject({ sku: "FB-ESP-250", price: 9.5, currency: "GBP", availability: "in stock", gtin: null });
    expect(xml.products[3].availability).toBe("out of stock");
    const tsv = readFeed("id\ttitle\tprice\tsale price\tavailability\nA1\tBeans\t10.00 GBP\t8.00 GBP\tin stock\n\tNo id\t1 GBP\t\tin stock");
    expect(tsv.products).toEqual([expect.objectContaining({ sku: "A1", price: 8, currency: "GBP" })]);
    expect(tsv.unread).toBe(1);
  });
  it("catches a mistyped barcode", () => {
    expect(validGtin("4006381333931")).toBe(true);
    expect(validGtin("4006381333932")).toBe(false);
    expect(validGtin("0000000000000")).toBe(false);
  });
  it("has a plain fix for every check", () => {
    for (const c of FEED_CHECKS) expect(c.fails({}), c.id).toBeTypeOf("boolean");
  });
});

describe("small readers", () => {
  it("finds who sells a site's adverts", () => {
    expect(readAdsTxt("google.com, pub-1, DIRECT, x\n# google.com, a, DIRECT\nx.example, 2, RESELLER\nbad line")).toEqual({ google: true, sellers: 2 });
    expect(readAdsTxt("<!doctype html><p>google.com, pub-1, DIRECT</p>")).toEqual({ google: false, sellers: 0 });
  });
  it("finds the main phrase in a question", () => {
    expect(phraseOf("What is the best coffee subscription in the UK?")).toBe("best coffee subscription in uk");
  });
  it("counts a brand once for each question", () => {
    const q = (brands: string[]) => ({ question: "q", volume: 1, brands, searches: [], firstSeen: null, lastSeen: null, sources: [] });
    expect(tally({ total: 2, questions: [q(["A", "A", "B"]), q(["A"])] }).brands).toEqual([
      { name: "A", questions: 2 },
      { name: "B", questions: 1 },
    ]);
  });
  it("fills blanks and reads a pasted grid", () => {
    const out = [{ kind: "look_up" as const, title: "", text: "first", at: "" }];
    expect(fill("Check {{ page }} using {{result}} and {{step 1}}, not {{other}}", { Page: "/a" }, out)).toBe("Check /a using first and first, not {{other}}");
    expect(readGrid("Page\tFor\n/a\tpeople\n/b\toffices\n", ["Page", "For"])).toEqual([
      { Page: "/a", For: "people" },
      { Page: "/b", For: "offices" },
    ]);
    expect(whenText({ type: "schedule", every: "week" })).toBe("Every Monday morning");
  });
  it("points out figures that were in no lookup", () => {
    const data = ['{"mention_rate":0.56,"answers":120}'];
    expect(untraced("You were named in 56% of 120 answers.", data)).toEqual([]);
    expect(untraced("You were named in 56%, and sales rose 41% to £9,300.", data)).toEqual(["41%", "£9,300"]);
    expect(untraced("1. Fix it by 3 January 2027\n2. See [this](/p/998877)", data)).toEqual([]);
  });
});
