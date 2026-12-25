import { selectAll } from "css-select";
import type { AnyNode, Element } from "domhandler";
import type { Page } from "./page";
import { visibleText } from "./page";
import { type PageKind, pageDate, typesOf } from "./page-checks";

export type Fact = { category: string; subject: string; value: string };
const drop = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)));

/** Questions on the page with the text below them. Only what a visitor can already read. */
export function questionsOn(p: Page): { q: string; a: string }[] {
  const out: { q: string; a: string }[] = [];
  for (const h of selectAll<AnyNode, Element>("h2, h3, h4, summary, dt", p.doc)) {
    const q = visibleText([h]);
    if (!q.endsWith("?")) continue;
    let a = "";
    for (let n = h.next; n; n = n.next) {
      if ("name" in n && /^(h[1-6]|dt)$/.test((n as Element).name)) break;
      a = `${a} ${visibleText([n])}`.trim();
    }
    if (a) out.push({ q, a: a.replace(/\s+/g, " ").slice(0, 1000) });
  }
  return out.slice(0, 20);
}
/** Structured data built only from what the page shows. Anything we could not find is listed, never guessed. */
export function makeSchema(p: Page, i: { url: string; kind: PageKind; brand: string; domain: string }): { json: object; missing: string[] } {
  const home = `https://${i.domain}/`;
  const org = { "@type": "Organization", "@id": `${home}#organisation`, name: i.brand, url: home };
  const missing: string[] = [];
  const graph: object[] = [];
  const all = (q: string) => selectAll<AnyNode, Element>(q, p.doc);
  if (i.kind === "home") {
    const logo = p.images.find((x) => /logo/i.test(`${x.src} ${x.alt ?? ""}`))?.src;
    const social = p.links.map((l) => l.href).filter((h) => /(facebook|instagram|linkedin|youtube|x|twitter|tiktok|pinterest)\.com\/[^/?]+/.test(h) && !/share|intent/.test(h));
    if (!logo) missing.push("Your logo's address (logo)");
    if (!social.length) missing.push("Links to your social profiles (sameAs)");
    graph.push(drop({ ...org, logo: logo && new URL(logo, i.url).href, sameAs: [...new Set(social)] }), {
      "@type": "WebSite",
      "@id": `${home}#website`,
      url: home,
      name: i.brand,
      publisher: { "@id": org["@id"] },
    });
  } else if (i.kind === "product") {
    const price = p.text.match(/(£|€|\$)\s?(\d[\d,]*(?:\.\d{2})?)/);
    if (!price) missing.push("The price, which we could not find on the page");
    const stock = /out of stock|sold out/i.test(p.text) ? "OutOfStock" : /add to (?:basket|cart|bag)|in stock|buy now/i.test(p.text) ? "InStock" : null;
    if (!stock) missing.push("Whether it is in stock");
    missing.push("The product code (sku or gtin)");
    graph.push(
      drop({
        "@type": "Product",
        name: p.h1[0] ?? p.title,
        description: p.description,
        image: p.images
          .slice(0, 5)
          .filter((x) => x.src && !/logo|icon/i.test(x.src))
          .map((x) => new URL(x.src, i.url).href),
        brand: { "@type": "Brand", name: i.brand },
        offers:
          price &&
          drop({
            "@type": "Offer",
            url: i.url,
            price: price[2].replace(/,/g, ""),
            priceCurrency: { "£": "GBP", "€": "EUR", $: "USD" }[price[1]],
            availability: stock && `https://schema.org/${stock}`,
          }),
      }),
    );
  } else if (i.kind === "article") {
    const by = p.text.slice(0, 5000).match(/\bby\s+(\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){1,2})/u)?.[1];
    const day = pageDate({ nodes: p.schema, all, page: p });
    if (!by) missing.push("The author's name, which we could not find on the page");
    if (!day) missing.push("The date it was published and last updated");
    graph.push(
      drop({
        "@type": "Article",
        headline: (p.h1[0] ?? p.title).slice(0, 110),
        description: p.description,
        mainEntityOfPage: i.url,
        dateModified: day,
        author: by && { "@type": "Person", name: by },
        publisher: { "@type": "Organization", name: i.brand, url: home },
      }),
    );
  } else graph.push(drop({ "@type": "WebPage", "@id": i.url, url: i.url, name: p.title || p.h1[0], description: p.description, isPartOf: { "@type": "WebSite", url: home, name: i.brand } }));
  const qa = questionsOn(p);
  if (qa.length >= 2) graph.push({ "@type": "FAQPage", mainEntity: qa.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) });
  const trail = new URL(i.url).pathname.split("/").filter(Boolean);
  if (trail.length)
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: [
        { name: "Home", item: home },
        ...trail.map((s, n) => ({ name: n === trail.length - 1 ? (p.h1[0] ?? s) : s.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase()), item: `${home}${trail.slice(0, n + 1).join("/")}` })),
      ].map((x, n) => ({ "@type": "ListItem", position: n + 1, ...x })),
    });
  return { json: { "@context": "https://schema.org", "@graph": graph }, missing };
}
export const schemaTag = (json: object): string => `<script type="application/ld+json">\n${JSON.stringify(json, null, 2).replace(/</g, "\\u003c")}\n</script>`;

/** llms.txt from pages we have read. */
export function makeLlmsTxt(i: { brand: string; summary: string; facts: Fact[]; pages: { url: string; title: string; kind: string; description?: string }[] }): string {
  const clean = (s: string) => s.replace(/\s+/g, " ").replace(/[[\]]/g, "").trim();
  const groups: [string, string[]][] = [
    ["Main pages", ["home", "pricing", "other"]],
    ["Products", ["product", "listing"]],
    ["Guides and articles", ["article"]],
  ];
  const out = [`# ${clean(i.brand)}`, "", `> ${clean(i.summary)}`];
  if (i.facts.length) out.push("", "## Key facts", "", ...i.facts.slice(0, 20).map((f) => `- ${clean(f.subject)}: ${clean(f.value)}`));
  for (const [name, kinds] of groups) {
    const rows = i.pages.filter((p) => kinds.includes(p.kind) && p.title).slice(0, 30);
    if (rows.length) out.push("", `## ${name}`, "", ...rows.map((p) => `- [${clean(p.title)}](${p.url})${p.description ? `: ${clean(p.description).slice(0, 160)}` : ""}`));
  }
  return `${out.join("\n")}\n`;
}
export { typesOf };
