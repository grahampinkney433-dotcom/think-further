import { marked } from "marked";
import sanitize from "sanitize-html";

/** Markdown to safe HTML. Scripts, styles, forms and unsafe links are removed. */
export function toHtml(markdown: string): string {
  return sanitize(marked.parse(markdown, { async: false, gfm: true }), {
    allowedTags: ["h1", "h2", "h3", "h4", "p", "ul", "ol", "li", "strong", "em", "a", "table", "thead", "tbody", "tr", "th", "td", "blockquote", "code", "pre", "hr", "br", "img"],
    allowedAttributes: { a: ["href", "title"], img: ["src", "alt"], th: ["scope"] },
    allowedSchemes: ["https", "http", "mailto"],
    transformTags: { th: (_, a) => ({ tagName: "th", attribs: { ...a, scope: "col" } }) },
  }).trim();
}
/** The title, and the rest without it. A page's own template usually prints the title. */
export const splitTitle = (markdown: string, fallback: string): { title: string; body: string } => {
  const m = markdown.trimStart().match(/^#\s+(.+?)\s*\n+/);
  return m ? { title: m[1].replace(/[*_`]/g, ""), body: markdown.trimStart().slice(m[0].length) } : { title: fallback, body: markdown };
};
