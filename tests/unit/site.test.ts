import { describe, expect, it } from "vitest";
import { botIn, readLogs, readTime } from "@/lib/bot-logs";
import { makeLlmsTxt, makeSchema, schemaTag } from "@/lib/generators";
import { readPage } from "@/lib/page";
import { checkPage } from "@/lib/page-checks";
import { parseRobots, robotsAllow } from "@/lib/robots";

const allow = (txt: string, bot: string, path: string) => robotsAllow(parseRobots(txt), bot, path).allowed;
describe("robots.txt", () => {
  it("uses the most specific group and the longest rule", () => {
    const txt = "User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /private\nAllow: /private/ok\n# note\nSitemap: https://a.example/s.xml";
    expect(allow(txt, "Googlebot", "/")).toBe(false);
    expect(allow(txt, "gptbot", "/")).toBe(true);
    expect(allow(txt, "ClaudeBot", "/private/x")).toBe(false);
    expect(allow(txt, "ClaudeBot", "/private/ok/1")).toBe(true);
    expect(parseRobots(txt).sitemaps).toEqual(["https://a.example/s.xml"]);
  });
  it("handles wildcards, end anchors, ties, empty rules and accents", () => {
    expect(allow("User-agent: *\nDisallow: /*.pdf$", "x", "/a/b.pdf")).toBe(false);
    expect(allow("User-agent: *\nDisallow: /*.pdf$", "x", "/a/b.pdf?x=1")).toBe(true);
    expect(allow("User-agent: *\nDisallow: /a*c*e", "x", "/abcde")).toBe(false);
    expect(allow("User-agent: *\nDisallow: /page\nAllow: /page", "x", "/page")).toBe(true);
    expect(allow("User-agent: *\nDisallow:", "x", "/anything")).toBe(true);
    expect(allow("User-agent: *\nDisallow: /café", "x", "/caf%C3%A9/menu")).toBe(false);
    expect(allow("Disallow: /", "x", "/")).toBe(true);
    expect(allow("", "x", "/")).toBe(true);
  });
});

const page = (url: string, body: string, extra: Partial<Parameters<typeof checkPage>[0]> = {}) =>
  checkPage({ url, status: 200, headers: new Headers(), body, ms: 100, redirects: [], robots: null, inSitemap: null, today: "2026-12-25", ...extra });
const result = (r: ReturnType<typeof checkPage>, id: string) => r.checks.find((c) => c.id === id)?.result;
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
const good = `<html lang="en-GB"><head><title>How long do coffee beans stay fresh?</title><meta name="description" content="Most beans stay fresh for four weeks after roasting. Here is how to store them."><link rel="canonical" href="https://a.example/guides/fresh">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"x","dateModified":"2026-11-02","author":{"@type":"Person","name":"Ada Example"}}</script></head><body><main><h1>How long do coffee beans stay fresh?</h1><p class="byline">By Ada Example, updated 2 November 2026</p>
<p>Coffee beans taste best for about four weeks after roasting when you keep them sealed.</p><h2>How should I store them?</h2><p>Use a sealed bag. ${words(200)} 30 days, 250 g and 18 °C, 40% less.</p><h2>Can I freeze beans?</h2><p>Yes. ${words(120)}</p><table><tr><th>Storage</th><th>Weeks</th></tr></table>
<a href="/">Home</a><a href="/shop">Shop</a><a href="/about">About</a><a href="https://research.example.org/study">Study</a></main></body></html>`;

describe("page checks", () => {
  it("gives a well-made article full marks", () => {
    const r = page("https://a.example/guides/fresh", good);
    expect(r.kind).toBe("article");
    expect(r.checks.filter((c) => c.result !== "pass")).toEqual([]);
    expect(r.score).toBe(100);
  });
  it("finds a page that needs JavaScript, and one that hides from search", () => {
    const r = page("https://a.example/app", '<html><head><title></title><meta name="robots" content="noindex"></head><body><div id="root"></div></body></html>');
    expect([result(r, "no_js"), result(r, "noindex"), result(r, "title"), result(r, "h1")]).toEqual(["fail", "fail", "fail", "fail"]);
    expect(r.score).toBeLessThan(45);
    expect(result(page("https://a.example/", good, { headers: new Headers({ "x-robots-tag": "nosnippet" }) }), "noindex")).toBe("fail");
  });
  it("compares the price in the data with the price on the page", () => {
    const at = (data: string, shown: string) =>
      result(
        page(
          "https://a.example/products/x",
          `<html><head><script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer","price":${data}}}</script></head><body><h1>x</h1><p>${shown}</p></body></html>`,
        ),
        "offer_match",
      );
    expect(at('"1299.00"', "£1,299")).toBe("pass");
    expect(at("12.5", "£12.50")).toBe("pass");
    expect(at("12", "£112.00")).toBe("fail");
    expect(at("17", "£17.50")).toBe("fail");
  });
  it("judges a broken page only on being broken", () => expect(page("https://a.example/x", "gone", { status: 404 })).toMatchObject({ score: 0, checks: [{ id: "status" }] }));
  it("says when robots.txt keeps AI search out", () => {
    const r = page("https://a.example/guides/fresh", good, { robots: parseRobots("User-agent: OAI-SearchBot\nDisallow: /guides") });
    expect(r.checks.find((c) => c.id === "robots")).toMatchObject({ result: "fail", found: "robots.txt keeps out OAI-SearchBot." });
  });
});

describe("generators", () => {
  it("only writes what the page shows, and lists what is missing", () => {
    const html = `<title>Decaf</title><h1>Decaf beans</h1><img src="/decaf.jpg"><p>£12.50</p><button>Add to basket</button>`;
    const { json, missing } = makeSchema(readPage(html, "https://a.example/products/decaf"), { url: "https://a.example/products/decaf", kind: "product", brand: "A", domain: "a.example" });
    expect(JSON.stringify(json)).toContain('"price":"12.50","priceCurrency":"GBP","availability":"https://schema.org/InStock"');
    expect(missing).toEqual(["The product code (sku or gtin)"]);
    const bare = makeSchema(readPage("<h1>Thing</h1>"), { url: "https://a.example/products/t", kind: "product", brand: "A", domain: "a.example" });
    expect(JSON.stringify(bare.json)).not.toContain("offers");
    expect(bare.missing).toHaveLength(3);
  });
  it("cannot break out of the script tag", () => expect(schemaTag({ a: "</script><script>alert(1)" }).match(/<\/script>/g)).toHaveLength(1));
  it("takes questions with their visible answers", () => {
    const { json } = makeSchema(readPage(good, "https://a.example/guides/fresh"), { url: "https://a.example/guides/fresh", kind: "article", brand: "A", domain: "a.example" });
    const faq = (json as { "@graph": { "@type": string; mainEntity?: { name: string; acceptedAnswer: { text: string } }[] }[] })["@graph"].find((g) => g["@type"] === "FAQPage");
    expect(faq?.mainEntity?.map((q) => q.name)).toEqual(["How should I store them?", "Can I freeze beans?"]);
    expect(faq?.mainEntity?.[1].acceptedAnswer.text).toMatch(/^Yes\./);
  });
  it("writes llms.txt in groups", () =>
    expect(
      makeLlmsTxt({ brand: "A", summary: "We roast.", facts: [{ category: "price", subject: "Post", value: "£3" }], pages: [{ url: "https://a.example/g", title: "Guide [1]", kind: "article" }] }),
    ).toBe("# A\n\n> We roast.\n\n## Key facts\n\n- Post: £3\n\n## Guides and articles\n\n- [Guide 1](https://a.example/g)\n"));
});

describe("server logs", () => {
  const ua = "Mozilla/5.0 (compatible; GPTBot/1.3; +https://openai.com/gptbot)";
  const want = { ip: "192.0.2.1", path: "/shop", status: 200 };
  const formats: Record<string, string> = {
    Cloudflare: JSON.stringify({
      EdgeStartTimestamp: "2026-12-20T10:00:00Z",
      ClientRequestUserAgent: ua,
      ClientIP: "192.0.2.1",
      ClientRequestURI: "/shop?email=a@example.com",
      EdgeResponseStatus: 200,
    }),
    CloudFront: `#Version: 1.0\n#Fields: date time x-edge-location sc-bytes c-ip cs-method cs(Host) cs-uri-stem sc-status cs(Referer) cs(User-Agent)\n2026-12-20\t10:00:00\tLHR\t1\t192.0.2.1\tGET\th\t/shop\t200\t-\t${encodeURIComponent(ua)}`,
    Fastly: `{"timestamp":"2026-12-20T10:00:00+0000","client_ip":"192.0.2.1","url":"/shop","response_status":200,"request_user_agent":"${ua}"}`,
    Akamai: JSON.stringify({ reqTimeSec: "1766224800.123", cliIP: "192.0.2.1", reqPath: "/shop", statusCode: "200", UA: encodeURIComponent(ua) }).replace(
      "1766224800",
      String(Date.UTC(2026, 11, 20, 10) / 1000),
    ),
    "Google Cloud": JSON.stringify({ timestamp: "2026-12-20T10:00:00.1Z", httpRequest: { requestUrl: "https://a.example/shop?x=1", status: 200, userAgent: ua, remoteIp: "192.0.2.1" } }),
    Vercel: JSON.stringify([{ id: "1", timestamp: Date.UTC(2026, 11, 20, 10), proxy: { path: "/shop?x", statusCode: 200, userAgent: [ua], clientIp: "192.0.2.1" } }]),
    Netlify: JSON.stringify({ timestamp: "2026-12-20T10:00:00Z", client_ip: "192.0.2.1", url: "https://a.example/shop", status_code: 200, user_agent: ua }),
    nginx: `192.0.2.1 - - [20/Dec/2026:10:00:00 +0000] "GET /shop?a=1 HTTP/1.1" 200 512 "-" "${ua}"`,
  };
  for (const [name, body] of Object.entries(formats))
    it(`reads ${name}`, () => {
      const { lines, unread } = readLogs(body);
      expect(unread).toBe(0);
      expect(lines[0]).toMatchObject(want);
      expect(botIn(lines[0].userAgent)?.token).toBe("GPTBot");
      expect(lines[0].at.toISOString().slice(0, 16)).toBe("2026-12-20T10:00");
    });
  it("tells similar crawlers apart and skips rubbish", () => {
    expect(botIn("Applebot/0.1")?.token).toBe("Applebot");
    expect(botIn("Mozilla/5.0 Chrome/130")).toBeUndefined();
    expect(readLogs("hello\n{broken\n")).toEqual({ lines: [], unread: 2 });
    for (const t of ["1766224800", "1766224800000", "1766224800000000", "1766224800000000000"]) expect(readTime(t)?.getTime()).toBe(1766224800000);
  });
});
