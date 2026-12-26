import { selectAll } from "css-select";
import type { AnyNode, Element } from "domhandler";
import { textContent } from "domutils";
import { parseDocument } from "htmlparser2";
import type { ProductIn } from "@/providers/integrations/types";
import { headerKey, parseCsv } from "./csv";
import { stripHtml } from "./text";

/** "17.00 GBP", "£17", "GBP 17,50". Null when there is no plain number. */
export function readPrice(v: string | undefined): { price: number | null; currency: string | null } {
  if (!v) return { price: null, currency: null };
  const currency = v.match(/\b[A-Z]{3}\b/)?.[0] ?? ({ "£": "GBP", "€": "EUR", $: "USD" } as Record<string, string>)[v.match(/[£€$]/)?.[0] ?? ""] ?? null;
  const n = v
    .replace(/[^\d.,]/g, "")
    .replace(/,(?=\d{3}\b)/g, "")
    .replace(",", ".");
  const price = n === "" || Number.isNaN(Number(n)) ? null : Number(n);
  return { price, currency };
}
export const readStock = (v: string | undefined): string | null => {
  const s = (v ?? "").toLowerCase().replace(/[_-]+/g, " ").trim();
  return !s
    ? null
    : /out of stock|sold out|unavailable|discontinued/.test(s)
      ? "out of stock"
      : /pre ?order/.test(s)
        ? "preorder"
        : /back ?order/.test(s)
          ? "backorder"
          : /in ?stock|available|instock/.test(s)
            ? "in stock"
            : null;
};
type Raw = Record<string, string>;
const productOf = (r: Raw): ProductIn | null => {
  const sku = r.id || r.sku || r.item_id;
  const title = r.title || r.name;
  if (!sku || !title) return null;
  const p = readPrice(r.sale_price || r.price);
  return {
    sku: sku.slice(0, 200),
    title: title.slice(0, 500),
    brand: r.brand || null,
    url: r.link || r.url || null,
    gtin: r.gtin || r.barcode || null,
    mpn: r.mpn || null,
    price: p.price,
    currency: p.currency,
    availability: readStock(r.availability),
    category: r.product_type || r.google_product_category || r.category || null,
    description: r.description ? stripHtml(r.description).slice(0, 5000) : null,
    imageUrl: r.image_link || r.image_url || null,
    shipping: r.shipping || r.shipping_label || null,
    condition: r.condition || null,
  };
};
/** Reads a Google Merchant Center product feed: RSS or Atom XML, or a tab or comma separated file. */
export function readFeed(body: string): { products: ProductIn[]; unread: number } {
  const rows: Raw[] = [];
  if (/^\s*(?:\uFEFF)?\s*</.test(body)) {
    const doc = parseDocument(body, { xmlMode: true });
    for (const item of selectAll<AnyNode, Element>("item, entry", doc)) {
      const r: Raw = {};
      for (const c of item.children) {
        if (!("name" in c)) continue;
        const e = c as Element;
        const k = e.name.replace(/^g:/, "").toLowerCase();
        const v = k === "link" && e.attribs.href ? e.attribs.href : textContent(e).replace(/\s+/g, " ").trim();
        // g: values win over plain RSS ones of the same name.
        if (v && (!r[k] || e.name.startsWith("g:"))) r[k] = v;
      }
      rows.push(r);
    }
  } else {
    const first = body.slice(0, body.indexOf("\n") + 1 || undefined);
    const tabbed = first.includes("\t");
    const table = tabbed
      ? body
          .split(/\r?\n/)
          .filter(Boolean)
          .map((l) => l.split("\t").map((c) => c.replace(/^"|"$/g, "").trim()))
      : parseCsv(body);
    const head = (table[0] ?? []).map(headerKey);
    for (const line of table.slice(1)) rows.push(Object.fromEntries(head.map((h, i) => [h, (line[i] ?? "").trim()])));
  }
  const products = rows.flatMap((r) => productOf(r) ?? []);
  return { products, unread: rows.length - products.length };
}

/** GS1 check digit, so a mistyped barcode is caught. */
export function validGtin(v: string | null | undefined): boolean {
  const d = (v ?? "").replace(/\s/g, "");
  if (!/^(\d{8}|\d{12,14})$/.test(d) || /^0+$/.test(d)) return false;
  const digits = [...d].map(Number);
  const check = digits.pop();
  const sum = digits.reverse().reduce((s, n, i) => s + n * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === check;
}
export type FeedGap = { id: string; label: string; why: string; fix: string; severity: "high" | "medium" | "low" };
export const FEED_CHECKS: (FeedGap & { fails: (p: Record<string, any>) => boolean })[] = [
  {
    id: "price",
    label: "No price",
    severity: "high",
    why: "Shopping answers show a price beside almost every product.",
    fix: "Add the price and currency.",
    fails: (p) => p.price === null || !p.currency,
  },
  {
    id: "availability",
    label: "No stock status",
    severity: "high",
    why: "Assistants avoid products they cannot tell are in stock.",
    fix: "Add in stock or out of stock.",
    fails: (p) => !p.availability,
  },
  { id: "url", label: "No product page", severity: "high", why: "There is nowhere to send a buyer.", fix: "Add the address of the product's page.", fails: (p) => !p.url },
  {
    id: "gtin",
    label: "No barcode",
    severity: "medium",
    why: "The barcode is how a product is matched across shops and reviews.",
    fix: "Add the GTIN, EAN or UPC. If the product has none, add your own part number and brand.",
    fails: (p) => !p.gtin && !(p.mpn && p.brand),
  },
  {
    id: "gtin_valid",
    label: "Barcode is wrong",
    severity: "high",
    why: "A barcode that fails its own check digit cannot be matched.",
    fix: "Check the number on the packaging.",
    fails: (p) => Boolean(p.gtin) && !validGtin(p.gtin),
  },
  { id: "image", label: "No picture", severity: "medium", why: "Shopping results are shown with pictures.", fix: "Add the address of a clear picture.", fails: (p) => !p.image_url },
  {
    id: "description",
    label: "Short or missing description",
    severity: "medium",
    why: "Assistants match products to a buyer's needs from the words you give.",
    fix: "Write at least 150 characters: what it is, who it suits, size and materials.",
    fails: (p) => (p.description ?? "").length < 150,
  },
  { id: "brand", label: "No brand", severity: "low", why: "People often ask for a brand by name.", fix: "Add the brand.", fails: (p) => !p.brand },
  { id: "category", label: "No product type", severity: "low", why: "It helps match a product to a question about that kind of product.", fix: "Add a product type.", fails: (p) => !p.category },
  {
    id: "shipping",
    label: "No delivery details",
    severity: "low",
    why: "Delivery cost and time often decide which shop is shown.",
    fix: "Add delivery cost and time in Merchant Center.",
    fails: (p) => !p.shipping,
  },
];
