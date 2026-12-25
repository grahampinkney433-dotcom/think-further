import { selectAll, selectOne } from "css-select";
import { type AnyNode, type Document, type Element, isTag, isText } from "domhandler";
import { getAttributeValue, textContent } from "domutils";
import { parseDocument } from "htmlparser2";

export type Page = {
  doc: Document;
  title: string;
  description: string;
  h1: string[];
  headings: { level: number; text: string }[];
  text: string;
  words: number;
  lang: string | null;
  canonical: string | null;
  robots: string;
  links: { href: string; text: string; rel: string }[];
  images: { src: string; alt: string | null }[];
  schema: Record<string, any>[];
  schemaErrors: number;
};
const SKIP = new Set(["script", "style", "noscript", "template", "svg", "iframe", "head"]);
const BLOCK = new Set([
  "p",
  "div",
  "section",
  "article",
  "li",
  "tr",
  "br",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "ul",
  "ol",
  "header",
  "footer",
  "main",
  "nav",
  "aside",
  "blockquote",
  "dt",
  "dd",
  "td",
  "th",
  "figcaption",
  "summary",
  "details",
  "form",
]);
export function visibleText(nodes: AnyNode[], skip = SKIP): string {
  let out = "";
  const walk = (n: AnyNode) => {
    if (isText(n)) out += n.data;
    else if (isTag(n)) {
      if (skip.has(n.name) || "hidden" in n.attribs || n.attribs["aria-hidden"] === "true" || /display:\s*none|visibility:\s*hidden/.test(n.attribs.style ?? "")) return;
      const b = BLOCK.has(n.name);
      if (b) out += "\n";
      n.children.forEach(walk);
      if (b) out += "\n";
    } else if ("children" in n) n.children.forEach(walk);
  };
  nodes.forEach(walk);
  return out
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
const attr = (e: Element | null, n: string): string | null => (e ? (getAttributeValue(e, n) ?? null) : null);
/** Reads a page the way a crawler without JavaScript does. */
export function readPage(html: string, url = ""): Page {
  const doc = parseDocument(html);
  const all = (q: string) => selectAll<AnyNode, Element>(q, doc);
  const one = (q: string) => selectOne<AnyNode, Element>(q, doc);
  const meta = (name: string) => attr(one(`meta[name="${name}" i]`), "content") ?? attr(one(`meta[property="${name}" i]`), "content") ?? "";
  const body = one("body");
  const text = visibleText(body ? body.children : doc.children);
  const schema: Record<string, any>[] = [];
  let schemaErrors = 0;
  for (const s of all('script[type="application/ld+json" i]')) {
    try {
      const add = (v: any): void => {
        if (Array.isArray(v)) v.forEach(add);
        else if (v?.["@graph"]) add(v["@graph"]);
        else if (v && typeof v === "object") schema.push(v);
      };
      add(JSON.parse(textContent(s)));
    } catch {
      schemaErrors++;
    }
  }
  const abs = (h: string | null) => {
    try {
      return h ? new URL(h, url || undefined).href : null;
    } catch {
      return null;
    }
  };
  return {
    doc,
    text,
    words: text.split(/\s+/).filter(Boolean).length,
    title: one("head > title, title")
      ? textContent(one("title") as Element)
          .replace(/\s+/g, " ")
          .trim()
      : "",
    description: meta("description") || meta("og:description"),
    h1: all("h1")
      .map((e) => visibleText([e]))
      .filter(Boolean),
    headings: all("h1,h2,h3,h4")
      .map((e) => ({ level: Number(e.name[1]), text: visibleText([e]) }))
      .filter((h) => h.text),
    lang: attr(one("html"), "lang"),
    canonical: abs(attr(one('link[rel="canonical" i]'), "href")),
    robots: `${meta("robots")} ${meta("googlebot")}`.trim().toLowerCase(),
    links: all("a[href]").flatMap((e) => {
      const href = abs(attr(e, "href"));
      return href && /^https?:/.test(href) ? [{ href, text: visibleText([e]), rel: attr(e, "rel") ?? "" }] : [];
    }),
    images: all("img").map((e) => ({ src: attr(e, "src") ?? "", alt: attr(e, "alt") })),
    schema,
    schemaErrors,
  };
}
export const schemaTypes = (p: Page): string[] => [...new Set(p.schema.flatMap((s) => ([] as string[]).concat(s["@type"] ?? [])))];
