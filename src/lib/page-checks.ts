import { selectAll, selectOne } from "css-select";
import type { AnyNode, Element } from "domhandler";
import { getAttributeValue, textContent } from "domutils";
import { audit } from "./config";
import { hostOf } from "./domains";
import { type Page, readPage, visibleText } from "./page";
import { parseRobots, type Robots, robotsAllow } from "./robots";

export type PageKind = "home" | "product" | "article" | "listing" | "pricing" | "other";
export type Area = "access" | "reading" | "structure" | "schema" | "freshness" | "authorship" | "evidence";
export const AREAS: Record<Area, string> = {
  access: "Can AI reach it?",
  reading: "Can AI read it?",
  structure: "Is it easy to quote?",
  schema: "Is it labelled for machines?",
  freshness: "Is it up to date?",
  authorship: "Who stands behind it?",
  evidence: "Does it back up what it says?",
};
export type Severity = "high" | "medium" | "low";
export type Result = "pass" | "warn" | "fail";
export type CheckResult = { id: string; area: Area; label: string; severity: Severity; result: Result; found: string; fix: string };
export type PageInput = {
  url: string;
  status: number;
  headers: { get(name: string): string | null };
  body: string;
  ms: number;
  redirects: string[];
  robots: Robots | null;
  inSitemap: boolean | null;
  today?: string;
};
type Look = PageInput & { page: Page; kind: PageKind; main: string; nodes: Record<string, any>[]; one: (q: string) => Element | null; all: (q: string) => Element[] };
type Outcome = [Result, string, string?] | null;
type Check = { id: string; area: Area; label: string; severity: Severity; only?: PageKind[]; run: (l: Look) => Outcome };

const attr = (e: Element | null, n: string) => (e ? (getAttributeValue(e, n) ?? "") : "");
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
export const typesOf = (n: Record<string, any>): string[] => ([] as unknown[]).concat(n["@type"] ?? []).map((t) => String(t).replace(/^https?:\/\/schema\.org\//i, ""));
/** Every labelled item in the structured data, at any depth. */
export function allNodes(schema: unknown): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  const walk = (v: any) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      if (v["@type"]) out.push(v);
      Object.values(v).forEach(walk);
    }
  };
  walk(schema);
  return out;
}
const ARTICLE = ["Article", "BlogPosting", "NewsArticle", "TechArticle", "Report"];
const has = (l: Look, types: string[]) => l.nodes.some((n) => typesOf(n).some((t) => types.includes(t)));
export function pageKind(url: string, p: Page): PageKind {
  const path = new URL(url).pathname.toLowerCase();
  const types = new Set(allNodes(p.schema).flatMap(typesOf));
  if (path === "/" || /^\/[a-z]{2}(-[a-z]{2})?\/?$/.test(path)) return "home";
  if (/\/(pricing|plans|prices)\b/.test(path)) return "pricing";
  if (types.has("Product") || types.has("ProductGroup")) return /\/(collections?|category|categories|shop)\/?($|[^/]+\/?$)/.test(path) && !/\/products?\//.test(path) ? "listing" : "product";
  if (ARTICLE.some((t) => types.has(t)) || /\/(blog|news|articles?|guides?|insights|advice|how-to)\/[^/]+/.test(path) || selectOne<AnyNode, Element>("article h1", p.doc)) return "article";
  if (/\/(shop|collections?|category|categories|products)\/?/.test(path) || types.has("ItemList") || types.has("CollectionPage")) return "listing";
  return "other";
}
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*";
const SHOWN_DATE = new RegExp(`\\b(?:\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\.?,?\\s+(20\\d\\d)|${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+(20\\d\\d)|(20\\d\\d)-\\d\\d-\\d\\d)`, "i");
/** The newest date the page gives for itself, from its markup, its time tags or its text. */
export function pageDate(l: { nodes: Record<string, any>[]; all: Look["all"]; page: Page }): string | null {
  const found = [
    ...l.nodes.flatMap((n) => [n.dateModified, n.datePublished]),
    ...l.all('meta[property="article:modified_time"], meta[property="article:published_time"]').map((e) => attr(e, "content")),
    ...l.all("time[datetime]").map((e) => attr(e, "datetime")),
    l.page.text.slice(0, 6000).match(new RegExp(`(?:updated|published|reviewed|posted)[^.]{0,30}?(${SHOWN_DATE.source})`, "i"))?.[1],
  ].flatMap((v) => {
    const t = Date.parse(String(v ?? "").replace(/(\d)(st|nd|rd|th)\b/, "$1"));
    return Number.isFinite(t) && t < Date.now() + 86_400_000 * 2 ? [t] : [];
  });
  return found.length ? new Date(Math.max(...found)).toISOString().slice(0, 10) : null;
}
const PRICE = /(?:£|€|\$)\s?\d[\d,]*(?:\.\d{2})?|\d[\d,]*(?:\.\d{2})?\s?(?:GBP|EUR|USD)\b/;
const QUESTION = /^(?:how|what|why|when|where|which|who|can|do|does|is|are|should|will)\b|\?$/i;

export const CHECKS: Check[] = [
  // ---------- access ----------
  {
    id: "status",
    area: "access",
    label: "The page loads",
    severity: "high",
    run: (l) => (l.status === 200 ? ["pass", "It loads normally."] : ["fail", `It answers with code ${l.status}.`, "Fix the address, or send visitors to the right page with a permanent redirect."]),
  },
  {
    id: "https",
    area: "access",
    label: "Secure address",
    severity: "medium",
    run: (l) => (l.url.startsWith("https:") ? ["pass", "It uses https."] : ["fail", "It uses http.", "Move the page to https and redirect the old address."]),
  },
  {
    id: "noindex",
    area: "access",
    label: "Allowed in search",
    severity: "high",
    run: (l) => {
      const rule = `${l.page.robots} ${l.headers.get("x-robots-tag") ?? ""}`.toLowerCase();
      if (/\b(noindex|none)\b/.test(rule)) return ["fail", "The page asks search engines to leave it out.", "Remove the noindex rule if you want AI assistants to find this page."];
      if (/\bnosnippet\b|max-snippet:\s*0\b/.test(rule))
        return ["fail", "The page asks search engines not to quote it.", "Remove the nosnippet rule. Google does not use such pages in its AI answers."];
      return ["pass", "No rule keeps it out."];
    },
  },
  {
    id: "robots",
    area: "access",
    label: "AI search crawlers allowed",
    severity: "high",
    run: (l) => {
      if (!l.robots) return null;
      const u = new URL(l.url);
      const shut = ["Googlebot", "bingbot", "OAI-SearchBot", "PerplexityBot", "Claude-SearchBot"].filter((b) => !robotsAllow(l.robots as Robots, b, u.pathname + u.search).allowed);
      return shut.length
        ? ["fail", `robots.txt keeps out ${shut.join(", ")}.`, "Change robots.txt so these search crawlers can read this page."]
        : ["pass", "robots.txt lets the main AI search crawlers in."];
    },
  },
  {
    id: "canonical",
    area: "access",
    label: "Main address set",
    severity: "medium",
    run: (l) => {
      if (!l.page.canonical) return ["warn", "No canonical link.", "Add a canonical link that points to this page's main address."];
      const key = (u: string) =>
        u
          .replace(/^https?:\/\/(www\.)?/, "")
          .replace(/[?#].*$/, "")
          .replace(/\/$/, "");
      return key(l.page.canonical) === key(l.url)
        ? ["pass", "It points to itself."]
        : ["warn", `It points to ${l.page.canonical}.`, "Check this is right. AI search will use the other address in place of this one."];
    },
  },
  {
    id: "sitemap",
    area: "access",
    label: "Listed in your sitemap",
    severity: "low",
    run: (l) => (l.inSitemap === null ? null : l.inSitemap ? ["pass", "It is in the sitemap."] : ["warn", "It is not in the sitemap.", "Add it to your XML sitemap so crawlers find it sooner."]),
  },
  {
    id: "speed",
    area: "access",
    label: "Answers quickly",
    severity: "low",
    run: (l) =>
      l.ms <= audit.slowMs
        ? ["pass", `It answered in ${l.ms} ms.`]
        : ["warn", `It took ${(l.ms / 1000).toFixed(1)} seconds to answer.`, "Ask your developer or host to speed up the server's first reply."],
  },
  // ---------- reading ----------
  {
    id: "no_js",
    area: "reading",
    label: "Readable without JavaScript",
    severity: "high",
    run: (l) => {
      const shell = l.one("#root, #app, #__next, #__nuxt");
      const empty = shell && visibleText([shell]).length < 50;
      const found = `${count(l.page.words, "word")} in the page's own code.`;
      if (l.page.words < audit.minWords)
        return [
          "fail",
          `${found}${empty ? " The rest is added by JavaScript." : ""}`,
          "Many AI crawlers do not run JavaScript. Ask your developer to send the main text in the page itself (server rendering).",
        ];
      if (l.page.words < audit.goodWords && ["article", "other"].includes(l.kind)) return ["warn", found, "This is short. Check that all the text is there with JavaScript switched off."];
      return ["pass", found];
    },
  },
  {
    id: "weight",
    area: "reading",
    label: "Not overloaded with code",
    severity: "low",
    run: (l) => {
      const kb = Math.round(l.body.length / 1024);
      return kb > audit.heavyKb
        ? ["warn", `The page is ${kb.toLocaleString("en-GB")} KB of code.`, "Crawlers may stop reading before the end. Move large scripts and data out of the page."]
        : ["pass", `${kb} KB.`];
    },
  },
  {
    id: "language",
    area: "reading",
    label: "Language stated",
    severity: "low",
    run: (l) => (l.page.lang ? ["pass", `Marked as ${l.page.lang}.`] : ["warn", "No language set.", 'Add a language to the html tag, such as lang="en-GB".']),
  },
  {
    id: "images",
    area: "reading",
    label: "Images described",
    severity: "low",
    run: (l) => {
      const n = l.page.images.length;
      const bad = l.page.images.filter((i) => i.alt === null).length;
      return !n
        ? null
        : bad / n > 0.2
          ? ["warn", `${bad} of ${count(n, "image")} have no description.`, "Add alt text that says what each image shows. Use empty alt text for decoration."]
          : ["pass", `${n - bad} of ${count(n, "image")} handled.`];
    },
  },
  // ---------- structure ----------
  {
    id: "title",
    area: "structure",
    label: "Clear title",
    severity: "medium",
    run: (l) => {
      const t = l.page.title;
      if (!t) return ["fail", "There is no title.", "Add a title that says what the page is about."];
      if (t.length < 15) return ["warn", `“${t}” is very short.`, "Say what the page is about, then your brand name."];
      return t.length > 70 ? ["warn", `The title is ${t.length} letters long and may be cut off.`, "Put the important words first and keep it under 60 to 70 letters."] : ["pass", `“${t}”`];
    },
  },
  {
    id: "description",
    area: "structure",
    label: "Page summary",
    severity: "low",
    run: (l) =>
      l.page.description.length >= 50
        ? ["pass", "There is a meta description."]
        : ["warn", l.page.description ? "The meta description is very short." : "No meta description.", "Write one or two sentences that say what the reader will find."],
  },
  {
    id: "h1",
    area: "structure",
    label: "One main heading",
    severity: "medium",
    run: (l) =>
      l.page.h1.length === 1
        ? ["pass", `“${l.page.h1[0].slice(0, 80)}”`]
        : l.page.h1.length
          ? ["warn", `${l.page.h1.length} main headings.`, "Keep one H1 and turn the others into H2s."]
          : ["fail", "No main heading.", "Add one H1 that names the page."],
  },
  {
    id: "sections",
    area: "structure",
    label: "Split into sections",
    severity: "medium",
    only: ["article", "other", "pricing"],
    run: (l) => {
      const n = l.page.headings.filter((h) => h.level === 2 || h.level === 3).length;
      if (l.page.words < 300) return n ? ["pass", count(n, "section heading")] : null;
      return n >= Math.min(8, Math.floor(l.page.words / 350)) && n > 0
        ? ["pass", count(n, "section heading")]
        : ["warn", `${count(n, "section heading")} for ${count(l.page.words, "word")}.`, "Add headings so each section answers one question. AI assistants quote sections, not whole pages."];
    },
  },
  {
    id: "questions",
    area: "structure",
    label: "Answers real questions",
    severity: "low",
    only: ["article", "pricing", "product", "other"],
    run: (l) => {
      const n = l.page.headings.filter((h) => h.level > 1 && QUESTION.test(h.text)).length;
      return n
        ? ["pass", `${count(n, "heading")} written as a question.`]
        : ["warn", "No headings written as questions.", "Use the questions customers ask as headings, and answer each one in the first sentence below it."];
    },
  },
  {
    id: "answer_first",
    area: "structure",
    label: "Answer comes first",
    severity: "medium",
    only: ["article"],
    run: (l) => {
      const first = l
        .all("main p, article p, p")
        .map((e) => visibleText([e]))
        .find((t) => t.split(/\s+/).length >= 8 && !/^(?:by|published|updated|written)\b/i.test(t));
      if (!first) return null;
      const n = first.split(/\s+/).length;
      return n <= 70 ? ["pass", `The first paragraph is ${n} words.`] : ["warn", `The first paragraph is ${n} words long.`, "Start with a two-sentence answer, then explain."];
    },
  },
  {
    id: "tables",
    area: "structure",
    label: "Facts in a table",
    severity: "low",
    only: ["pricing", "article"],
    run: (l) => {
      const all = l.all("main table, article table, body table");
      if (all.some((t) => selectOne<AnyNode, Element>("th", t))) return ["pass", `${count(all.length, "table")} with headings.`];
      return all.length
        ? ["warn", "The table has no heading cells.", "Mark the first row or column as headings (th)."]
        : ["warn", "No table.", "Put prices, options or comparisons in a simple table. Assistants copy tables well."];
    },
  },
  {
    id: "links",
    area: "structure",
    label: "Linked to the rest of your site",
    severity: "low",
    run: (l) => {
      const host = hostOf(l.url);
      const n = new Set(l.page.links.filter((x) => hostOf(x.href) === host && x.href.split("#")[0] !== l.url).map((x) => x.href.split("#")[0])).size;
      return n >= 3 ? ["pass", `${count(n, "link")} to your other pages.`] : ["warn", `${count(n, "link")} to your other pages.`, "Link to related pages so crawlers can find them."];
    },
  },
  // ---------- schema ----------
  {
    id: "schema_valid",
    area: "schema",
    label: "Structured data is valid",
    severity: "medium",
    run: (l) =>
      l.page.schemaErrors
        ? ["fail", `${count(l.page.schemaErrors, "block")} cannot be read.`, "Fix the JSON. One missing comma or quote makes the whole block useless."]
        : l.page.schema.length
          ? ["pass", [...new Set(l.nodes.flatMap(typesOf))].slice(0, 6).join(", ")]
          : ["warn", "No structured data.", "Add schema.org data. Our generator can write it for you."],
  },
  {
    id: "schema_fits",
    area: "schema",
    label: "Right kind of structured data",
    severity: "medium",
    only: ["home", "product", "article"],
    run: (l) => {
      const want = { home: ["Organization", "LocalBusiness", "OnlineStore", "Store", "Corporation", "WebSite"], product: ["Product", "ProductGroup"], article: ARTICLE }[l.kind as "home"];
      return has(l, want)
        ? ["pass", `It has ${want.find((t) => l.nodes.some((n) => typesOf(n).includes(t)))} data.`]
        : ["warn", `No ${want[0]} data.`, `Add ${want[0]} structured data. Our generator can write it for you.`];
    },
  },
  {
    id: "offer_match",
    area: "schema",
    label: "Price in the data matches the page",
    severity: "high",
    only: ["product", "pricing"],
    run: (l) => {
      const prices = l.nodes.filter((n) => typesOf(n).some((t) => t === "Offer" || t === "AggregateOffer")).flatMap((o) => [o.price, o.lowPrice].filter((v) => v !== undefined && v !== ""));
      if (!prices.length) return l.kind === "product" ? ["warn", "No price in the structured data.", "Add an Offer with the price, currency and stock."] : null;
      const shown = l.page.text.replace(/(\d),(?=\d{3})/g, "$1");
      const seen = prices.some((p) => new RegExp(`(?<!\\d)${String(Number(p)).replace(".", "\\.")}(?:\\.0{1,2}|0)?(?!\\.?\\d)`).test(shown));
      return seen
        ? ["pass", `${prices[0]} is in the data and on the page.`]
        : ["fail", `The data says ${prices[0]}, which is not on the page.`, "Make the two match. AI assistants may quote the wrong price."];
    },
  },
  // ---------- freshness ----------
  {
    id: "date",
    area: "freshness",
    label: "Shows a recent date",
    severity: "medium",
    only: ["article", "pricing"],
    run: (l) => {
      const d = pageDate(l);
      if (!d) return ["warn", "No date found.", "Show when the page was last updated, in the text and in the structured data."];
      const months = (Date.parse(l.today ?? new Date().toISOString()) - Date.parse(d)) / 2_629_800_000;
      return months > audit.staleMonths ? ["warn", `Last dated ${d}.`, "Check the facts, update the page and change the date. Only change the date if you change the page."] : ["pass", `Dated ${d}.`];
    },
  },
  // ---------- authorship ----------
  {
    id: "author",
    area: "authorship",
    label: "Names the author",
    severity: "medium",
    only: ["article"],
    run: (l) => {
      const marked = l.nodes.some((n) => n.author);
      const shown =
        l.one('[rel~="author"], [itemprop="author"], [class*="byline" i], [class*="author" i]') ||
        /\b(?:written |reviewed )?by\s+\p{Lu}[\p{L}'’-]+\s+\p{Lu}[\p{L}'’-]+/iu.test(l.page.text.slice(0, 5000));
      return shown
        ? ["pass", marked ? "On the page and in the data." : "Shown on the page."]
        : marked
          ? ["warn", "Only in the structured data.", "Show the author on the page too."]
          : ["fail", "No author found.", "Name the person who wrote it, and link to a page about them."];
    },
  },
  {
    id: "contact",
    area: "authorship",
    label: "Easy to see who you are",
    severity: "low",
    only: ["home", "product", "pricing"],
    run: (l) =>
      l.page.links.some((x) => /about|contact|our-story/i.test(new URL(x.href).pathname))
        ? ["pass", "It links to an about or contact page."]
        : ["warn", "No link to an about or contact page.", "Link to a page with your company name, address and contact details."],
  },
  // ---------- evidence ----------
  {
    id: "sources",
    area: "evidence",
    label: "Links to its sources",
    severity: "low",
    only: ["article"],
    run: (l) => {
      const host = hostOf(l.url);
      const out = new Set(
        l.page.links.filter((x) => hostOf(x.href) !== host && !/facebook|instagram|twitter|x\.com|linkedin|pinterest|youtube|tiktok/.test(hostOf(x.href) ?? "")).map((x) => hostOf(x.href)),
      ).size;
      return out ? ["pass", `It links to ${count(out, "other website")}.`] : ["warn", "It links to no outside sources.", "Link to where your facts and figures come from."];
    },
  },
  {
    id: "figures",
    area: "evidence",
    label: "Uses specific facts",
    severity: "low",
    only: ["article"],
    run: (l) => {
      const n = (l.main.match(/\b\d+(?:[.,]\d+)?\s?(?:%|°\s?[CF]\b|(?:per cent|percent|kg|g|ml|cm|mm|km|miles|minutes|hours|days|weeks|months|years|people|customers)\b)|(?:£|€|\$)\s?\d/gi) ?? [])
        .length;
      return n >= 3 ? ["pass", `${count(n, "specific figure")}.`] : ["warn", `${count(n, "specific figure")}.`, "Add exact figures you can stand behind: sizes, times, prices or test results."];
    },
  },
  {
    id: "price_shown",
    area: "evidence",
    label: "Price shown as text",
    severity: "high",
    only: ["product", "pricing"],
    run: (l) =>
      PRICE.test(l.page.text)
        ? ["pass", `${l.page.text.match(PRICE)?.[0]}`]
        : ["fail", "No price in the page text.", "Write the price as text in the page. Assistants skip or guess prices they cannot read."],
  },
];
/** How a failed check is worded in a list of problems, and as a job. */
export const PROBLEMS: Record<string, [string, string]> = {
  status: ["The page does not load", "Get {n} to load"],
  https: ["The address is not secure", "Move {n} to a secure address"],
  noindex: ["Hidden from search", "Let search engines show {n}"],
  robots: ["AI search crawlers are kept out", "Let AI search crawlers read {n}"],
  canonical: ["The main address is not clear", "Set the main address on {n}"],
  sitemap: ["Missing from your sitemap", "Add {n} to your sitemap"],
  speed: ["Slow to answer", "Speed up {n}"],
  no_js: ["Little text without JavaScript", "Make the text on {n} readable without JavaScript"],
  weight: ["Mostly code, not text", "Cut the code on {n}"],
  language: ["The language is not stated", "State the language on {n}"],
  images: ["Images without a description", "Describe the images on {n}"],
  title: ["The title is missing or unclear", "Write a clear title for {n}"],
  description: ["No clear page summary", "Write a summary for {n}"],
  h1: ["No single main heading", "Add one main heading to {n}"],
  sections: ["Not split into sections", "Split {n} into sections"],
  questions: ["Does not answer clear questions", "Answer real questions on {n}"],
  answer_first: ["The answer comes too late", "Put the answer first on {n}"],
  tables: ["Facts are not in a table", "Put the facts in a table on {n}"],
  links: ["Few links to the rest of your site", "Link {n} to the rest of your site"],
  schema_valid: ["Structured data is missing or broken", "Add working structured data to {n}"],
  schema_fits: ["The structured data does not fit the page", "Use the right structured data on {n}"],
  offer_match: ["The price in the data does not match the page", "Correct the price data on {n}"],
  date: ["No recent date", "Show a recent date on {n}"],
  author: ["No named author", "Name the author on {n}"],
  contact: ["Hard to see who you are", "Show who you are on {n}"],
  sources: ["No links to sources", "Link to your sources on {n}"],
  figures: ["Few specific facts", "Add specific facts to {n}"],
  price_shown: ["No price in the text", "Show the price as text on {n}"],
};
export const problemOf = (id: string, fallback: string): string => PROBLEMS[id]?.[0] ?? fallback;
export const jobOf = (id: string, pages: string, fallback: string): string => PROBLEMS[id]?.[1].replace("{n}", pages) ?? fallback;
export const CHECK_BY_ID = new Map(CHECKS.map((c) => [c.id, c]));

export type PageReport = { kind: PageKind; score: number; checks: CheckResult[]; page: Page };
/** Each check counts 3, 2 or 1 by how serious it is. Pass is full marks, a warning is half. Checks that do not fit the page are left out. */
export function checkPage(input: PageInput): PageReport {
  const page = readPage(input.body, input.url);
  const doc = page.doc;
  const main = selectOne<AnyNode, Element>("main, article", doc);
  const look: Look = {
    ...input,
    page,
    kind: pageKind(input.url, page),
    main: main ? visibleText([main]) : page.text,
    nodes: allNodes(page.schema),
    one: (q) => selectOne<AnyNode, Element>(q, doc),
    all: (q) => selectAll<AnyNode, Element>(q, doc),
  };
  // A page that does not load has nothing else worth judging.
  const list = input.status === 200 ? CHECKS : CHECKS.filter((c) => c.id === "status");
  const checks = list.flatMap((c): CheckResult[] => {
    if (c.only && !c.only.includes(look.kind)) return [];
    const o = c.run(look);
    return o ? [{ id: c.id, area: c.area, label: c.label, severity: c.severity, result: o[0], found: o[1], fix: o[2] ?? "" }] : [];
  });
  const w = audit.severityWeights;
  const top = checks.reduce((s, c) => s + w[c.severity], 0);
  const got = checks.reduce((s, c) => s + w[c.severity] * (c.result === "pass" ? 1 : c.result === "warn" ? 0.5 : 0), 0);
  return { kind: look.kind, score: top ? Math.round((got / top) * 100) : 0, checks, page };
}
/** Text of a data block, for the generators. */
export const nodeText = (e: AnyNode): string => textContent(e).trim();
export { parseRobots };
