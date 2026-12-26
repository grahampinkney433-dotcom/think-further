import type { IncomingMessage, ServerResponse } from "node:http";
import { WORLD } from "./world";

export type FakePage = { status?: number; html?: string; type?: string; headers?: Record<string, string> };
/** Tests can set any address, such as "fernbrook.example/robots.txt". A function can answer by user agent. */
export const pages = new Map<string, FakePage | ((ua: string) => FakePage)>();
const shell = (title: string, description: string, body: string, head = "") =>
  `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>${title}</title><meta name="description" content="${description}">${head}</head><body><header><nav><a href="/">Home</a> <a href="/shop">Shop</a> <a href="/subscriptions">Subscriptions</a> <a href="/about">About</a> <a href="/thin">News</a></nav></header><main>${body}</main></body></html>`;
const org = `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: WORLD.brand.name, url: `https://${WORLD.brand.domain}` })}</script>`;
export const FERNBROOK: Record<string, string> = {
  "/": shell(
    "Fernbrook Coffee: fresh roasted coffee by post",
    "Speciality coffee roasted to order and posted within a day.",
    "<h1>Coffee roasted for you this week</h1><p>We roast in small batches and post within a day. Choose beans or a subscription.</p><h2>How it works</h2><p>Pick a coffee, choose a grind and tell us how often. You can pause any time.</p>",
    org,
  ),
  "/shop": shell(
    "Shop coffee beans | Fernbrook Coffee",
    "Beans for espresso, filter and decaf.",
    `<h1>Coffee beans</h1><ul>${WORLD.products.map((p) => `<li><a href="/products/${p.sku.toLowerCase()}">${p.title}</a> £${p.price.toFixed(2)}</li>`).join("")}</ul>`,
  ),
  "/subscriptions": shell(
    "Coffee subscriptions | Fernbrook Coffee",
    "Fresh coffee every month from £17.",
    `<article><h1>Coffee subscriptions</h1><p>By Example Author. Updated <time datetime="2026-11-20">20 November 2026</time>.</p><p>A Fernbrook monthly subscription costs £17 and includes 500g of fresh coffee. Postage is free in the UK.</p><h2>How much does a coffee subscription cost?</h2><p>Ours costs £17 a month. In a 2026 survey of 40 roasters, the average price was £18.50.</p><h2>Can I pause it?</h2><p>Yes. You can pause, skip or cancel at any time from your account.</p><table><tr><th>Plan</th><th>Price</th></tr><tr><td>Monthly</td><td>£17</td></tr></table><p><a href="https://homebarista.example/guides/espresso-beans">How to choose beans</a></p></article>`,
    `<link rel="canonical" href="https://${WORLD.brand.domain}/subscriptions">`,
  ),
  "/about": shell("About us", "", "<h1>About Fernbrook</h1><p>A small roastery.</p>"),
  "/cart": shell("Your basket", "", "<h1>Your basket</h1><p>Your basket is empty.</p>"),
  "/thin": `<!doctype html><html><head><title></title></head><body><div id="root"></div><script src="/app.js"></script></body></html>`,
};
for (const p of WORLD.products)
  FERNBROOK[`/products/${p.sku.toLowerCase()}`] = shell(
    `${p.title} | Fernbrook Coffee`,
    p.title,
    `<h1>${p.title}</h1><p>£${p.price.toFixed(2)}</p><button>Add to basket</button>`,
    `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Product", name: p.title, sku: p.sku, offers: { "@type": "Offer", price: p.price, priceCurrency: "GBP", availability: "https://schema.org/InStock" } })}</script>`,
  );

/** A Google Merchant Center feed with one product missing its barcode and picture. */
export const feedXml = (host: string): string =>
  `<?xml version="1.0"?><rss xmlns:g="http://base.google.com/ns/1.0" version="2.0"><channel><title>Fernbrook</title>${WORLD.products
    .map(
      (p, i) =>
        `<item><g:id>${p.sku}</g:id><title>${p.title}</title><link>https://${host}/products/${p.sku.toLowerCase()}</link><g:price>${p.price.toFixed(2)} GBP</g:price><g:availability>${i === 3 ? "out_of_stock" : "in_stock"}</g:availability><g:brand>Fernbrook</g:brand><description>Fresh roasted coffee, ground to suit how you brew it at home or sent as whole beans.</description>${i ? `<g:gtin>501234567890${[0, 0, 7, 4][i]}</g:gtin><g:image_link>https://${host}/img/${i}.jpg</g:image_link>` : ""}<g:product_type>Coffee</g:product_type></item>`,
    )
    .join("")}</channel></rss>`;

export function handleSites(req: IncomingMessage, res: ServerResponse, url: URL): boolean {
  const m = url.pathname.match(/^\/site\/([^/]+)(\/.*)?$/);
  if (!m) return false;
  const host = m[1].replace(/^www\./, ""),
    path = m[2] || "/";
  const send = (p: FakePage) => {
    res.writeHead(p.status ?? 200, { "content-type": p.type ?? "text/html; charset=utf-8", ...p.headers }).end(p.html ?? "");
    return true;
  };
  const set = pages.get(`${host}${path}${url.search}`) ?? pages.get(`${host}${path}`);
  if (set) return send(typeof set === "function" ? set(req.headers["user-agent"] ?? "") : set);
  if (path === "/ads.txt")
    return host === "dailygrindreview.example"
      ? send({ html: "# sellers\ngoogle.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\nadnetwork.example, 123, RESELLER", type: "text/plain" })
      : send({ status: 404, html: "Not found" });
  if (host === "dailygrindreview.example" && path === "/")
    return send({ html: shell("Daily Grind Review", "Coffee, tested", `<h1>Coffee, tested</h1><p>Reviews.</p><a href="/media-kit">Advertise with us</a>`) });
  if (path === "/feed.xml") return send({ html: feedXml(host), type: "application/xml" });
  if (path === "/robots.txt") return send({ html: `User-agent: *\nAllow: /\nDisallow: /private\n\nUser-agent: CCBot\nDisallow: /\n\nSitemap: https://${host}/sitemap.xml`, type: "text/plain" });
  if (path === "/sitemap.xml")
    return send({
      html: `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(FERNBROOK)
        .map((p) => `<url><loc>https://${host}${p}</loc></url>`)
        .join("")}</urlset>`,
      type: "application/xml",
    });
  if (host === WORLD.brand.domain || host.startsWith("fernbrook-")) return FERNBROOK[path] ? send({ html: FERNBROOK[path] }) : send({ status: 404, html: "<h1>Not found</h1>" });
  if (path !== "/") return send({ status: 404, html: "Not found" });
  const c = WORLD.competitors.find((x) => x.domain === host);
  return send({ html: shell(c?.name ?? host, `Welcome to ${c?.name ?? host}`, `<h1>${c?.name ?? host}</h1><p>We sell coffee.</p>`) });
}
