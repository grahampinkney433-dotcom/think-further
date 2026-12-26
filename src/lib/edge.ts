import { selectAll, selectOne } from "css-select";
import { type AnyNode, type Element, isTag, isText } from "domhandler";
import { textContent } from "domutils";
import { type Page, readPage, visibleText } from "./page";

const DROP = new Set(["script", "style", "noscript", "template", "svg", "iframe", "head", "nav", "footer", "form", "button", "dialog", "canvas", "video", "audio", "object"]);
const KEEP: Record<string, string> = {
  h1: "h1",
  h2: "h2",
  h3: "h3",
  h4: "h4",
  h5: "h4",
  h6: "h4",
  p: "p",
  ul: "ul",
  ol: "ol",
  li: "li",
  table: "table",
  thead: "thead",
  tbody: "tbody",
  tr: "tr",
  th: "th",
  td: "td",
  dl: "dl",
  dt: "dt",
  dd: "dd",
  blockquote: "blockquote",
  figcaption: "p",
  summary: "h3",
  strong: "strong",
  b: "strong",
  em: "em",
  br: "br",
};
const BLOCKS = "h1,h2,h3,h4,h5,h6,p,ul,ol,li,table,dl,blockquote,div,section,article,summary,details,figure";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hidden = (e: Element) => "hidden" in e.attribs || e.attribs["aria-hidden"] === "true" || /display:\s*none|visibility:\s*hidden/.test(e.attribs.style ?? "");
const NOISE = /cookie|consent|newsletter|breadcrumb|share-|social|popup|modal|skip-link/i;
const noise = (e: Element) =>
  DROP.has(e.name) || hidden(e) || NOISE.test(`${e.attribs.class ?? ""} ${e.attribs.id ?? ""}`) || ["navigation", "contentinfo", "dialog", "search"].includes(e.attribs.role ?? "");

/** The part of the page that carries the content. */
const mainOf = (p: Page): AnyNode[] => {
  const main = selectOne<AnyNode, Element>("main, [role=main]", p.doc) ?? selectOne<AnyNode, Element>("article", p.doc) ?? selectOne<AnyNode, Element>("body", p.doc);
  return main ? [main] : p.doc.children;
};
function clean(n: AnyNode, base: string): string {
  if (isText(n)) return esc(n.data.replace(/\s+/g, " "));
  if (!isTag(n)) return "";
  if (noise(n)) return "";
  if (n.name === "br") return "<br>";
  if (n.name === "img") return n.attribs.alt?.trim() ? `<img alt="${esc(n.attribs.alt.trim())}" src="${esc(abs(n.attribs.src, base) ?? "")}">` : "";
  const inner = n.children.map((c) => clean(c, base)).join("");
  if (!inner.trim()) return "";
  if (n.name === "a") {
    const href = abs(n.attribs.href, base);
    return href ? `<a href="${esc(href)}">${inner}</a>` : inner;
  }
  const tag = KEEP[n.name];
  if (tag) return `<${tag}>${inner.trim()}</${tag}>`;
  // A box that holds only words becomes a paragraph, so nothing runs together.
  const boxy = ["div", "section", "article", "main", "header", "aside", "figure", "details", "address", "body"].includes(n.name);
  return boxy && !selectAll<AnyNode, Element>(BLOCKS, n.children).length ? `<p>${inner.trim()}</p>` : inner;
}
const abs = (h: string | undefined, base: string): string | null => {
  try {
    const u = new URL(h ?? "", base);
    return h && /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
};
/**
 * P37: the same page with the clutter taken out: no menus, scripts or pop-ups, tidy headings, the page's own structured data.
 * It is made only by removing things from the page people see. Nothing is written, reworded or added.
 */
export function agentVersion(html: string, url: string): { html: string; notes: string[] } {
  const p = readPage(html, url);
  const body = mainOf(p)
    .map((n) => clean(n, url))
    .join("\n")
    .replace(/\n{2,}/g, "\n");
  const data = selectAll<AnyNode, Element>('script[type="application/ld+json" i]', p.doc)
    .map((s) => textContent(s).trim())
    .filter((s) => {
      try {
        return Boolean(JSON.parse(s));
      } catch {
        return false;
      }
    })
    .map((s) => `<script type="application/ld+json">${s.replace(/<\//g, "<\\/")}</script>`);
  const notes = [
    `${Math.round(html.length / 1024)} KB becomes ${Math.max(1, Math.round((body.length + data.join("").length) / 1024))} KB.`,
    "Menus, scripts, forms and pop-ups are left out.",
    ...(p.schemaErrors ? ["Broken structured data was left out. Fix it on the page itself."] : []),
  ];
  const head = [
    '<meta charset="utf-8">',
    `<title>${esc(p.title)}</title>`,
    p.description && `<meta name="description" content="${esc(p.description)}">`,
    `<link rel="canonical" href="${esc(p.canonical ?? url)}">`,
    p.robots && `<meta name="robots" content="${esc(p.robots)}">`,
    ...data,
  ].filter(Boolean);
  return { html: `<!doctype html>\n<html lang="${esc(p.lang ?? "en")}">\n<head>\n${head.join("\n")}\n</head>\n<body>\n<main>\n${body}\n</main>\n</body>\n</html>`, notes };
}

const fold = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}£$€%.]+/gu, " ")
    .replace(/\.(?=\s|$)/g, "")
    .trim()
    .split(" ")
    .filter(Boolean);
const grams = (w: string[], n = 3): string[] => (w.length < n ? (w.length ? [w.join(" ")] : []) : w.slice(0, w.length - n + 1).map((_, i) => w.slice(i, i + n).join(" ")));
const numbers = (s: string): Set<string> => new Set((s.match(/[£$€]?\s?\d[\d,]*(?:\.\d+)?\s?%?/g) ?? []).map((x) => x.replace(/[\s,]/g, "")));
export type Compared = { similarity: number; added: string[]; missing: string[]; ok: boolean; reason: string | null };
/** Main text of the page as people see it, less menus and pop-ups. */
export function humanText(html: string, url = ""): string {
  const p = readPage(html, url);
  const walk = (n: AnyNode): string => (isText(n) ? n.data : isTag(n) ? (noise(n) ? " " : ` ${n.children.map(walk).join("")} `) : "");
  return mainOf(p).map(walk).join(" ").replace(/\s+/g, " ").trim();
}
/**
 * The guard. The agent version may not hold a word or a figure that people cannot see on the live page, and may not leave out much of what they can.
 * The score is the lower of the two shares, so padding and cutting both count against it.
 */
export function compareVersions(humanHtml: string, agentHtml: string, min: number): Compared {
  const all = readPage(humanHtml);
  const seen = fold(`${all.title} ${all.description} ${visibleText(all.doc.children)} ${all.images.map((i) => i.alt ?? "").join(" ")}`);
  const main = fold(humanText(humanHtml));
  const agent = readPage(agentHtml);
  const given = fold(agent.text);
  const words = new Set(seen);
  const pool = new Set([...grams(seen), ...grams(main)]);
  const a = grams(given),
    m = grams(main);
  const inHuman = a.length ? a.filter((g) => pool.has(g)).length / a.length : 0;
  const have = new Set(a);
  const kept = m.length ? m.filter((g) => have.has(g)).length / m.length : 0;
  const similarity = Math.min(inHuman, kept);
  const nums = numbers(`${all.title} ${all.description} ${visibleText(all.doc.children)}`);
  const newNumbers = [...numbers(agent.text)].filter((n) => !nums.has(n));
  const newWords = [...new Set(given.filter((w) => !words.has(w)))];
  const lost = [...numbers(humanText(humanHtml))].filter((n) => /[£$€%]/.test(n) && !numbers(agent.text).has(n));
  // Structured data must be the page's own, word for word.
  const own = new Set(all.schema.map((s) => JSON.stringify(s)));
  const newData = agent.schema.filter((s) => !own.has(JSON.stringify(s)));
  const reason = !m.length
    ? "We could not read any text on the page without running scripts, so there is nothing safe to serve."
    : newNumbers.length
      ? `It has a figure that is not on the page: ${newNumbers.slice(0, 3).join(", ")}.`
      : lost.length
        ? `It leaves out a price or percentage: ${lost.slice(0, 3).join(", ")}.`
        : newWords.length
          ? `It has words that are not on the page: ${newWords.slice(0, 5).join(", ")}.`
          : newData.length
            ? "Its structured data is not the page's own."
            : similarity < min
              ? `Only ${Math.floor(similarity * 100)}% of the wording matches. It needs ${Math.round(min * 100)}%.`
              : null;
  return { similarity, added: [...newNumbers, ...newWords], missing: lost, ok: !reason, reason };
}
