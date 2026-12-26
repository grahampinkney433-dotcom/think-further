import { classifyVisit, pathOf, type Visit } from "@/lib/attribution";
import { integrations } from "@/lib/config";
import { hmac, safeEqual } from "@/lib/crypto";
import { domainOf } from "@/lib/domains";
import { customerHost } from "@/lib/endpoints";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { readFeed } from "@/lib/feed";
import { ProviderError } from "@/lib/http";
import { safeFetch } from "@/lib/net";
import { stripHtml } from "@/lib/text";
import type { Connector, Credentials, OrderIn, ProductIn } from "./types";

/** Shop addresses are typed by customers, so every call goes through the fetcher that refuses private addresses. */
export async function shopJson(name: string, url: string, o: { method?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<{ data: any; headers: Headers }> {
  for (let attempt = 0; ; attempt++) {
    const r = await safeFetch(url, {
      method: o.method ?? (o.body === undefined ? "GET" : "POST"),
      headers: { accept: "application/json", ...(o.body === undefined ? {} : { "content-type": "application/json" }), ...o.headers },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      maxBytes: 30_000_000,
      maxRedirects: 0,
      timeoutMs: 60_000,
    });
    if ((r.status === 429 || r.status >= 500) && attempt < 3) {
      await new Promise((ok) => setTimeout(ok, Math.min(5000, 1000 * (Number(r.headers.get("retry-after")) || 2 ** attempt))));
      continue;
    }
    if (r.status < 200 || r.status > 299) throw new ProviderError(name, `HTTP ${r.status} ${r.body.slice(0, 200)}`, r.status);
    try {
      return { data: r.body ? JSON.parse(r.body) : null, headers: r.headers };
    } catch {
      throw new ProviderError(name, "The reply was not JSON", r.status);
    }
  }
}
const money = (v: any): number => Number(v?.shopMoney?.amount ?? 0);
export const REF_KEY = "alugence_ref";
export const HEARD_KEY = "alugence_heard";

// ---------- Shopify ----------
export const shopOf = (v: string): string => {
  const s = v
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  const shop = s.includes(".") ? s : `${s}.myshopify.com`;
  if (!/^[a-z0-9][a-z0-9-]*\.(myshopify\.com|example)$/.test(shop)) throw new UserError("Enter your shop's address, like your-shop.myshopify.com.");
  return shop;
};
const SCOPES = ["read_orders", "read_products", "read_inventory"];
export const shopifyToken = async (shop: string, body: Record<string, string>): Promise<Credentials> => {
  const { data } = await shopJson("Shopify", `https://${shop}/admin/oauth/access_token`, { body });
  return {
    shop,
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_in ? Date.now() + (data.expires_in - 300) * 1000 : undefined,
    ...(body.grant_type === "client_credentials" ? { clientId: body.client_id, clientSecret: body.client_secret } : {}),
  };
};
export async function shopify(c: Credentials, query: string, variables: Record<string, unknown> = {}): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const { data } = await shopJson("Shopify", `https://${c.shop}/admin/api/${integrations.shopifyVersion}/graphql.json`, {
      headers: { "x-shopify-access-token": String(c.accessToken) },
      body: { query, variables },
    });
    if (!data.errors) return data.data;
    if (data.errors.some((e: any) => e.extensions?.code === "THROTTLED") && attempt < 5) {
      await new Promise((ok) => setTimeout(ok, 2000));
      continue;
    }
    throw new ProviderError(
      "Shopify",
      data.errors
        .map((e: any) => e.message)
        .join("; ")
        .slice(0, 300),
      400,
    );
  }
}
const VISIT = "landingPage referrerUrl utmParameters { source medium }";
const ORDERS = `query Orders($after: String, $q: String) { orders(first: 100, after: $after, query: $q, sortKey: UPDATED_AT) {
  pageInfo { hasNextPage endCursor }
  nodes { legacyResourceId name createdAt cancelledAt currencyCode totalPriceSet { shopMoney { amount } } totalRefundedSet { shopMoney { amount } }
    customAttributes { key value } customer { id } shippingAddress { countryCodeV2 }
    customerJourneySummary { customerOrderIndex firstVisit { ${VISIT} } lastVisit { ${VISIT} } }
    lineItems(first: 50) { nodes { sku quantity discountedTotalSet { shopMoney { amount } } product { productType } variant { inventoryItem { unitCost { amount } } } } } } } }`;
const PRODUCTS = `query Products($after: String) { shop { currencyCode } products(first: 100, after: $after, query: "status:active") { pageInfo { hasNextPage endCursor }
  nodes { title vendor productType onlineStoreUrl description(truncateAt: 5000) featuredMedia { preview { image { url } } } variants(first: 100) { nodes { sku title barcode price inventoryQuantity availableForSale inventoryItem { unitCost { amount } } legacyResourceId } } } } }`;
const shopifyVisit = (v: any, site: string): Visit | null =>
  v ? classifyVisit({ referrer: v.referrerUrl, landing: v.landingPage, source: v.utmParameters?.source, medium: v.utmParameters?.medium, site }) : null;

export const shopifyConnector: Connector = {
  id: "shopify",
  name: "Shopify",
  group: "shop",
  reads: "Orders (total, refunds, products, country and how the customer arrived) and your products with price, cost and stock. We do not ask for names, emails or addresses.",
  needs: ["SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET"],
  fields: [
    { name: "shop", label: "Shop address", hint: "your-shop.myshopify.com" },
    { name: "client_id", label: "Client ID (only for your own private app)", hint: "Leave empty to connect with one click" },
    { name: "client_secret", label: "Client secret (only for your own private app)", secret: true },
  ],
  oauth: {
    scopes: SCOPES,
    authorize: ({ redirect, state, input }) =>
      `${customerHost(shopOf(input.shop))}/admin/oauth/authorize?${new URLSearchParams({ client_id: env("SHOPIFY_CLIENT_ID"), scope: SCOPES.join(","), redirect_uri: redirect, state })}`,
    exchange: async ({ code, query }) => {
      const { hmac: given = "", signature: _s, ...rest } = query;
      const message = Object.keys(rest)
        .sort()
        .map((k) => `${k}=${rest[k]}`)
        .join("&");
      if (!safeEqual(given, hmac(env("SHOPIFY_CLIENT_SECRET"), message))) throw new UserError("That reply did not come from Shopify. Please try again.");
      return shopifyToken(shopOf(query.shop ?? ""), { client_id: env("SHOPIFY_CLIENT_ID"), client_secret: env("SHOPIFY_CLIENT_SECRET"), code, expiring: "1" });
    },
  },
  withKeys: async (i) => {
    const shop = shopOf(i.shop ?? "");
    const creds = await shopifyToken(shop, { client_id: i.client_id, client_secret: i.client_secret, grant_type: "client_credentials" });
    return { creds, account: { id: shop, name: shop } };
  },
  refresh: (c) =>
    c.clientId
      ? shopifyToken(String(c.shop), { client_id: String(c.clientId), client_secret: String(c.clientSecret), grant_type: "client_credentials" })
      : shopifyToken(String(c.shop), { client_id: env("SHOPIFY_CLIENT_ID"), client_secret: env("SHOPIFY_CLIENT_SECRET"), refresh_token: String(c.refreshToken), grant_type: "refresh_token" }),
  accounts: async (c) => [{ id: String(c.shop), name: String(c.shop) }],
  sync: async ({ creds, from, site, save }) => {
    for (let after: string | null = null; ; ) {
      const { orders } = await shopify(creds, ORDERS, { after, q: `updated_at:>=${from}` });
      await save({
        orders: orders.nodes.map((o: any): OrderIn => {
          const attr = (k: string) => o.customAttributes.find((a: any) => a.key === k)?.value ?? null;
          const items = o.lineItems.nodes;
          const costed = items.length > 0 && items.every((i: any) => i.variant?.inventoryItem?.unitCost);
          const j = o.customerJourneySummary;
          const total = money(o.totalPriceSet);
          return {
            externalId: String(o.legacyResourceId),
            orderedAt: o.createdAt,
            person: o.customer?.id ?? null,
            visitRef: attr(REF_KEY),
            declared: attr(HEARD_KEY),
            first: shopifyVisit(j?.firstVisit, site),
            last: shopifyVisit(j?.lastVisit ?? j?.firstVisit, site),
            landingPage: pathOf((j?.lastVisit ?? j?.firstVisit)?.landingPage),
            isNew: typeof j?.customerOrderIndex === "number" ? j.customerOrderIndex === 0 : null,
            region: o.shippingAddress?.countryCodeV2 ?? null,
            category: items[0]?.product?.productType || null,
            gross: total,
            refunded: o.cancelledAt ? total : money(o.totalRefundedSet),
            margin: costed ? items.reduce((s: number, i: any) => s + money(i.discountedTotalSet) - Number(i.variant.inventoryItem.unitCost.amount) * i.quantity, 0) : null,
            currency: o.currencyCode,
            skus: items.map((i: any) => i.sku).filter(Boolean),
          };
        }),
      });
      if (!orders.pageInfo.hasNextPage) break;
      after = orders.pageInfo.endCursor;
    }
    for (let after: string | null = null; ; ) {
      const { shop, products } = await shopify(creds, PRODUCTS, { after });
      await save({
        products: products.nodes.flatMap((p: any) =>
          p.variants.nodes.map(
            (v: any): ProductIn => ({
              sku: v.sku || String(v.legacyResourceId),
              title: v.title && v.title !== "Default Title" ? `${p.title} ${v.title}` : p.title,
              brand: p.vendor,
              category: p.productType || null,
              url: p.onlineStoreUrl,
              gtin: v.barcode,
              price: Number(v.price),
              currency: shop.currencyCode,
              cost: v.inventoryItem?.unitCost ? Number(v.inventoryItem.unitCost.amount) : null,
              stock: v.inventoryQuantity,
              availability: v.availableForSale ? "in stock" : "out of stock",
              description: p.description || null,
              imageUrl: p.featuredMedia?.preview?.image?.url ?? null,
            }),
          ),
        ),
      });
      if (!products.pageInfo.hasNextPage) break;
      after = products.pageInfo.endCursor;
    }
  },
};

// ---------- WooCommerce ----------
const wooAuth = (c: Credentials) => ({ authorization: `Basic ${Buffer.from(`${c.key}:${c.secret}`).toString("base64")}` });
const COUNTED = new Set(["processing", "completed", "refunded", "on-hold", "cancelled"]);
export const woocommerce: Connector = {
  id: "woocommerce",
  name: "WooCommerce",
  group: "shop",
  reads: "Orders (total, refunds, products, country and how the customer arrived) and your products with price and stock. We ask your shop to leave out names, emails and addresses.",
  needs: [],
  fields: [
    { name: "site", label: "Shop website", hint: "your-shop.co.uk" },
    { name: "key", label: "Consumer key", hint: "WooCommerce, Settings, Advanced, REST API. Choose Read." },
    { name: "secret", label: "Consumer secret", secret: true },
  ],
  withKeys: async (i) => {
    const site =
      domainOf(i.site ?? "") &&
      (i.site ?? "")
        .trim()
        .replace(/^https?:\/\//, "")
        .replace(/\/+$/, "")
        .toLowerCase();
    if (!site) throw new UserError("Enter your shop's website address.");
    if (!/^ck_\w+$/.test(i.key ?? "") || !/^cs_\w+$/.test(i.secret ?? "")) throw new UserError("The key should start with ck_ and the secret with cs_.");
    const creds = { site, key: i.key, secret: i.secret };
    await shopJson("WooCommerce", `https://${site}/wp-json/wc/v3/orders?per_page=1&_fields=id`, { headers: wooAuth(creds) }).catch((e) => {
      if (e instanceof ProviderError && [401, 403].includes(e.status)) throw new UserError("Your shop did not accept that key. Check it has Read permission.");
      if (e instanceof ProviderError) throw new UserError("We could not find WooCommerce at that address. Check the address and that permalinks are switched on.");
      throw e;
    });
    return { creds, account: { id: site, name: site } };
  },
  sync: async ({ creds, from, site, save }) => {
    const all = async (path: string, each: (rows: any[]) => Promise<void>) => {
      for (let page = 1; ; page++) {
        const { data, headers } = await shopJson("WooCommerce", `https://${creds.site}/wp-json/wc/v3/${path}&per_page=100&page=${page}`, { headers: wooAuth(creds) });
        await each(data);
        if (page >= Number(headers.get("x-wp-totalpages") ?? 1)) break;
      }
    };
    await all(
      `orders?modified_after=${from}T00:00:00&dates_are_gmt=true&orderby=date&order=asc&_fields=id,status,date_created_gmt,currency,total,refunds,customer_id,line_items,meta_data,billing.country`,
      (rows) =>
        save({
          orders: rows
            .filter((o) => COUNTED.has(o.status))
            .map((o): OrderIn => {
              const meta = (k: string): string | null => {
                const v = o.meta_data?.find((m: any) => m.key === k)?.value;
                return typeof v === "string" && v ? v : null;
              };
              const at = "_wc_order_attribution_";
              const visit = meta(`${at}source_type`)
                ? classifyVisit({
                    referrer: meta(`${at}referrer`),
                    landing: meta(`${at}session_entry`),
                    source: meta(`${at}utm_source`)?.replace(/^\(direct\)$/, ""),
                    medium: meta(`${at}utm_medium`)?.replace(/^\(none\)$/, ""),
                    site,
                  })
                : null;
              const total = Number(o.total);
              const refunds = (o.refunds ?? []).reduce((s: number, r: any) => s + Math.abs(Number(r.total)), 0);
              return {
                externalId: String(o.id),
                orderedAt: `${o.date_created_gmt}Z`,
                person: o.customer_id ? String(o.customer_id) : null,
                visitRef: meta(`_${REF_KEY}`),
                declared: meta(`_${HEARD_KEY}`),
                first: visit,
                last: visit,
                landingPage: pathOf(meta(`${at}session_entry`)),
                isNew: null,
                region: o.billing?.country || null,
                category: null,
                gross: total,
                refunded: ["refunded", "cancelled"].includes(o.status) ? total : Math.min(total, refunds),
                currency: o.currency,
                skus: (o.line_items ?? []).map((i: any) => i.sku).filter(Boolean),
              };
            }),
        }),
    );
    const { data: currency } = await shopJson("WooCommerce", `https://${creds.site}/wp-json/wc/v3/data/currencies/current?_fields=code`, { headers: wooAuth(creds) }).catch(() => ({ data: null }));
    await all("products?status=publish&_fields=id,sku,name,permalink,price,stock_quantity,stock_status,categories,global_unique_id,short_description,images", (rows) =>
      save({
        products: rows.map(
          (p): ProductIn => ({
            sku: p.sku || String(p.id),
            title: stripHtml(p.name),
            url: p.permalink,
            gtin: p.global_unique_id || null,
            price: p.price === "" ? null : Number(p.price),
            currency: currency?.code ?? null,
            stock: p.stock_quantity,
            availability: p.stock_status === "instock" ? "in stock" : p.stock_status === "onbackorder" ? "on back order" : "out of stock",
            category: p.categories?.[0]?.name ?? null,
            description: p.short_description ? stripHtml(p.short_description).slice(0, 5000) : null,
            imageUrl: p.images?.[0]?.src ?? null,
          }),
        ),
      }),
    );
  },
};

// ---------- Google Merchant Center product feed ----------
/** The feed file a shop already gives Google. No Google sign-in is needed, and it has fields shop APIs leave out. */
export const productFeed: Connector = {
  id: "product_feed",
  name: "Google product feed",
  group: "shop",
  reads: "Your product list: name, price, stock, barcode, picture and delivery. It holds no customer data.",
  needs: [],
  fields: [{ name: "url", label: "Feed address", hint: "In Merchant Center: Settings, Data sources, then your file. XML, TSV and CSV work." }],
  withKeys: async (i) => {
    const url = (i.url ?? "").trim();
    if (!/^https:\/\//.test(url)) throw new UserError("Enter the full address of the feed, starting with https.");
    const { products } = await loadFeed(url);
    if (!products.length) throw new UserError("We could read that file, but found no products in it.");
    const host = new URL(url).hostname;
    return { creds: { url }, account: { id: host, name: `${host} (${products.length} products)` } };
  },
  sync: async ({ creds, currency, save }) => {
    const { products } = await loadFeed(String(creds.url));
    for (let i = 0; i < products.length; i += 1000) await save({ products: products.slice(i, i + 1000).map((p) => ({ ...p, currency: p.currency ?? currency })) });
  },
};
async function loadFeed(url: string) {
  const r = await safeFetch(url, { maxBytes: 40_000_000, timeoutMs: 60_000 });
  if (r.status !== 200) throw new UserError(`The feed answered with code ${r.status}. Check that the address opens without signing in.`);
  return readFeed(r.body);
}
