import { createHmac } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { addDays, isoDay } from "../../src/lib/format";
import { AD_TERMS, GROUPS, ordersBetween, searchesOn, sessionsFor } from "./money";
import { WORLD } from "./world";

export const SHOP = "fernbrook-shop.example";
export const WOO = "fernbrook-woo.example";
export const REVOKED = new Set<string>();
/** Every call that reached a connected service, so tests can prove what was and was not asked for. */
export const calls: { method: string; path: string; body: string; headers: Record<string, unknown> }[] = [];
const PII = { email: "jane.doe@example.com", first_name: "Jane", last_name: "Doe", phone: "07700 900123" };

export function handleIntegrations(req: IncomingMessage, res: ServerResponse, url: URL, body = "", self = ""): boolean {
  const p = url.pathname,
    q = url.searchParams;
  const send = (o: unknown, status = 200, headers: Record<string, string> = {}): true => {
    calls.push({ method: req.method ?? "GET", path: p + url.search, body, headers: req.headers });
    res.writeHead(status, { "content-type": "application/json", ...headers }).end(typeof o === "string" ? o : JSON.stringify(o));
    return true;
  };
  const go = (to: string): true => {
    res.writeHead(302, { location: to }).end();
    return true;
  };
  const form = new URLSearchParams(body);
  const token = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
  const denied = () => (!/^(at|cc)-/.test(token) || REVOKED.has(token) ? send({ error: { message: "Invalid credentials" } }, 401) : null);

  // ---------- sign-in pages: agree at once and come straight back ----------
  if (["/o/oauth2/v2/auth", "/services/oauth2/authorize", "/oauth/authorize"].includes(p)) {
    const back = new URL(q.get("redirect_uri") as string);
    if (q.get("state")) back.searchParams.set("state", q.get("state") as string);
    back.searchParams.set("code", "good");
    return go(back.href);
  }
  if (["/token", "/oauth/token", "/oauth/v1/token", "/services/oauth2/token", "/ims/token/v3"].includes(p) && req.method === "POST") {
    if (form.get("grant_type") === "authorization_code" && form.get("code") !== "good") return send({ error: "invalid_grant" }, 400);
    if (form.get("client_secret") === "wrong") return send({ error: "invalid_client" }, 401);
    return send({
      access_token: `at-${Date.now()}`,
      refresh_token: "rt-1",
      expires_in: 3600,
      scope:
        "https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/adwords https://www.googleapis.com/auth/content https://www.googleapis.com/auth/drive.file",
      instance_url: self,
    });
  }
  // ---------- publishing and tasks ----------
  if (p.startsWith("/lists/")) return send({ creationTime: "2026-12-01T00:00:00Z", prefixes: [{ ipv4Prefix: "192.0.2.0/24" }, { ipv6Prefix: "2001:db8::/32" }] });
  if (p === "/oauth/access_token") return send({ access_token: "at-webflow", token_type: "bearer", scope: "sites:read cms:read cms:write" });
  if (p === "/v2/sites") return denied() ?? send({ sites: [{ id: "site1", displayName: "Fernbrook" }] });
  if (p === "/v2/sites/site1/collections")
    return (
      denied() ??
      send({
        collections: [
          { id: "blog", displayName: "Blog posts", slug: "blog" },
          { id: "team", displayName: "Team", slug: "team" },
        ],
      })
    );
  if (p === "/v2/collections/blog")
    return (
      denied() ??
      send({
        id: "blog",
        slug: "blog",
        fields: [
          { slug: "name", type: "PlainText", isRequired: true },
          { slug: "slug", type: "PlainText", isRequired: true },
          { slug: "body", type: "RichText", isEditable: true },
          { slug: "post-summary", type: "PlainText" },
        ],
      })
    );
  if (p === "/v2/collections/team") return denied() ?? send({ id: "team", slug: "team", fields: [{ slug: "name", type: "PlainText", isRequired: true }] });
  if (/^\/v2\/collections\/\w+\/items$/.test(p) && req.method === "POST") return denied() ?? send({ id: "item1", ...JSON.parse(body) }, 202);
  if (p === "/upload/drive/v3/files") return denied() ?? send({ id: "doc1", webViewLink: "https://docs.google.com/document/d/doc1/edit" });
  if (p.startsWith("/1/")) {
    if (!/^OAuth oauth_consumer_key="[\w-]+", oauth_token="[\w-]+"$/.test(String(req.headers.authorization)) || String(req.headers.authorization).includes("bad-token"))
      return send("invalid token", 401);
    if (p === "/1/members/me") return send({ id: "me" });
    if (p === "/1/members/me/boards")
      return send([
        {
          id: "b1",
          name: "Marketing",
          lists: [
            { id: "l1", name: "To do" },
            { id: "l2", name: "Done" },
          ],
        },
      ]);
    if (p === "/1/cards") return send({ id: `c${calls.length}`, shortUrl: `https://trello.com/c/${calls.length}` });
  }
  if (/^\/site\/[^/]+\/wp-json\/wp\/v2\//.test(p)) {
    if (req.headers.authorization !== `Basic ${Buffer.from("editor:abcdabcdabcd").toString("base64")}`) return send({ code: "invalid_application_password" }, 401);
    if (p.endsWith("/users/me")) return send({ id: 2, name: "Editor", capabilities: { edit_posts: true } });
    if (p.endsWith("/posts") && req.method === "POST") return send({ id: 77, status: JSON.parse(body).status }, 201);
  }
  if (p === "/revoke" || p === "/services/oauth2/revoke" || p.startsWith("/oauth/v1/refresh-tokens/")) return send({});

  // ---------- Google ----------
  if (p === "/v1beta/accountSummaries")
    return (
      denied() ??
      send({
        accountSummaries: [
          {
            displayName: "Fernbrook",
            propertySummaries: [
              { property: "properties/1001", displayName: "Main site" },
              { property: "properties/1002", displayName: "Old site" },
            ],
          },
        ],
      })
    );
  if (/^\/v1beta\/properties\/\d+:runReport$/.test(p)) {
    const no = denied();
    if (no) return no;
    const b = JSON.parse(body);
    const { startDate, endDate } = b.dateRanges[0];
    const orders = ordersBetween(startDate, endDate).filter((o) => o.tracked);
    const rows: { d: string[]; m: number[] }[] = [];
    for (let day = startDate; day <= endDate; day = addDays(day, 1)) {
      const d8 = day.replace(/-/g, "");
      const of = (f: (o: (typeof orders)[number]) => boolean) => orders.filter((o) => o.day === day && f(o));
      const m = (source: string, list: typeof orders) => [sessionsFor(source, list.length, day), list.length, list.length, list.reduce((s, o) => s + o.total - o.refunded, 0)];
      if (b.dimensions.length === 2)
        for (const [s, name] of Object.entries(GROUPS))
          rows.push({
            d: [d8, name],
            m: m(
              s,
              of((o) => o.source === s),
            ),
          });
      else
        for (const e of ["chatgpt", "perplexity", "gemini", "copilot"])
          for (const page of ["/subscriptions", "/products/fb-esp-250", "/shop"]) {
            const list = of((o) => o.engine === e && new URL(o.landing).pathname === page);
            if (list.length)
              rows.push({
                d: [d8, "AI Assistant", { chatgpt: "chatgpt.com", perplexity: "perplexity.ai", gemini: "gemini.google.com", copilot: "copilot.com" }[e] as string, page],
                m: [list.length * 21, list.length, list.length, list.reduce((s, o) => s + o.total - o.refunded, 0)],
              });
          }
    }
    return send({
      rowCount: rows.length,
      metadata: { currencyCode: "GBP" },
      rows: rows.slice(Number(b.offset ?? 0)).map((r) => ({ dimensionValues: r.d.map((value) => ({ value })), metricValues: r.m.map((v) => ({ value: String(v) })) })),
    });
  }
  if (p === "/webmasters/v3/sites")
    return (
      denied() ??
      send({
        siteEntry: [
          { siteUrl: `sc-domain:${WORLD.brand.domain}`, permissionLevel: "siteOwner" },
          { siteUrl: "https://someone-else.example/", permissionLevel: "siteUnverifiedUser" },
        ],
      })
    );
  if (p.endsWith("/searchAnalytics/query")) {
    const no = denied();
    if (no) return no;
    const b = JSON.parse(body);
    const rows: unknown[] = [];
    for (let day = b.startDate; day <= b.endDate; day = addDays(day, 1)) {
      const list = searchesOn(day);
      const clicks = list.reduce((s, x) => s + x.clicks, 0) + 20,
        impressions = list.reduce((s, x) => s + x.impressions, 0) + 400;
      if (b.scope === "generativeAi") {
        if (b.dimensions.includes("page"))
          rows.push({ keys: [day, `https://${WORLD.brand.domain}/subscriptions`], clicks: 2, impressions: 60 }, { keys: [day, `https://${WORLD.brand.domain}/shop?x=1`], clicks: 1, impressions: 20 });
        else rows.push({ keys: [day], clicks: 3, impressions: 95 });
      } else if (b.dimensions.includes("query"))
        rows.push(
          ...list.map((x) => ({ keys: [day, x.query], clicks: x.clicks, impressions: x.impressions, position: x.position })),
          ...(day === b.endDate ? [{ keys: [day, "refund for jane.doe@example.com"], clicks: 1, impressions: 1, position: 1 }] : []),
        );
      else rows.push({ keys: [day], clicks, impressions, position: 8.1 });
    }
    return send({ rows: rows.slice(b.startRow ?? 0, (b.startRow ?? 0) + b.rowLimit) });
  }
  if (/^\/v\d+\/customers:listAccessibleCustomers$/.test(p)) return denied() ?? send({ resourceNames: ["customers/111", "customers/999"] });
  if (/^\/v\d+\/customers\/\d+\/googleAds:searchStream$/.test(p)) {
    const no = denied();
    if (no) return no;
    if (p.includes("/999/")) return send([{ error: { code: 403, message: "The customer account can't be accessed because it is not yet enabled" } }], 403);
    const { query } = JSON.parse(body);
    if (/FROM customer_client/.test(query))
      return send([
        {
          results: [
            { customerClient: { id: "111", descriptiveName: "Manager", manager: true, currencyCode: "GBP" } },
            { customerClient: { id: "222", descriptiveName: "Fernbrook Ads", manager: false, currencyCode: "GBP" } },
          ],
        },
      ]);
    const [, first, last] = query.match(/BETWEEN '([\d-]+)' AND '([\d-]+)'/);
    const months: string[] = [];
    for (let m = first; m <= last; m = `${addDays(m, 32).slice(0, 7)}-01`) months.push(m);
    return send(
      months.map((month) => ({
        results: AD_TERMS.map((t) => ({
          campaign: { name: t.campaign },
          campaignSearchTermView: { searchTerm: t.term },
          segments: { month },
          metrics: { clicks: String(t.clicks), impressions: String(t.impressions), costMicros: String(Math.round(t.cost * 1e6)), conversions: t.conversions, conversionsValue: t.value },
        })),
      })),
    );
  }

  // ---------- shops ----------
  const shop = p.match(/^\/site\/([^/]+)(\/.*)$/);
  if (shop?.[1] === SHOP) {
    if (shop[2] === "/admin/oauth/authorize") {
      const params = { code: "good", shop: SHOP, state: q.get("state") as string, timestamp: "1" };
      const message = Object.entries(params)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}=${v}`)
        .join("&"); // prettier-ignore
      return go(
        `${q.get("redirect_uri")}?${new URLSearchParams({
          ...params,
          hmac: createHmac("sha256", process.env.SHOPIFY_CLIENT_SECRET ?? "local-shopify-secret")
            .update(message)
            .digest("hex"),
        })}`,
      );
    }
    if (shop[2] === "/admin/oauth/access_token")
      return JSON.parse(body).client_secret === "wrong"
        ? send({ error: "invalid_client" }, 401)
        : send({ access_token: `at-shop-${Date.now()}`, scope: "read_orders", expires_in: 3600, refresh_token: "rt-shop" });
    if (shop[2].endsWith("/graphql.json")) {
      if (!String(req.headers["x-shopify-access-token"] ?? "").startsWith("at-")) return send({ errors: "Invalid API key" }, 401);
      const { query, variables } = JSON.parse(body);
      if (/articleCreate|pageCreate/.test(query))
        return send({ data: { articleCreate: { article: { id: "gid://shopify/Article/1", handle: "draft" }, userErrors: [] }, blogs: { nodes: [{ id: "gid://shopify/Blog/1", title: "News" }] } } });
      if (/blogs\(/.test(query)) return send({ data: { blogs: { nodes: [{ id: "gid://shopify/Blog/1", title: "News" }] } } });
      if (/query Products/.test(query))
        return send({
          data: {
            shop: { currencyCode: "GBP" },
            products: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: WORLD.products.map((x, i) => ({
                title: x.title,
                vendor: WORLD.brand.name,
                productType: x.sku === "FB-SUB-M" ? "Subscription" : "Beans",
                onlineStoreUrl: `https://${WORLD.brand.domain}/products/${x.sku.toLowerCase()}`,
                variants: {
                  nodes: [
                    {
                      sku: x.sku,
                      title: "Default Title",
                      barcode: `50000000000${i}`,
                      price: String(x.price),
                      inventoryQuantity: i === 3 ? 0 : 40,
                      availableForSale: i !== 3,
                      inventoryItem: { unitCost: { amount: String(x.price * 0.45) } },
                      legacyResourceId: String(100 + i),
                    },
                  ],
                },
              })),
            },
          },
        });
      const from = variables.q.match(/>=([\d-]+)/)[1];
      const all = ordersBetween(from, addDays(isoDay(), -1));
      const start = Number(variables.after ?? 0);
      const visit = (o: (typeof all)[number]) => ({
        landingPage: o.landing,
        referrerUrl: o.referrer,
        utmParameters: /utm_source/.test(o.landing) ? { source: new URL(o.landing).searchParams.get("utm_source"), medium: new URL(o.landing).searchParams.get("utm_medium") } : null,
      });
      const amount = (v: number) => ({ shopMoney: { amount: v.toFixed(2) } });
      return send({
        data: {
          orders: {
            pageInfo: { hasNextPage: start + 100 < all.length, endCursor: String(start + 100) },
            nodes: all.slice(start, start + 100).map((o) => ({
              legacyResourceId: o.id,
              name: `#${o.id}`,
              createdAt: o.at,
              cancelledAt: null,
              currencyCode: "GBP",
              totalPriceSet: amount(o.total),
              totalRefundedSet: amount(o.refunded),
              customAttributes: o.heard ? [{ key: "alugence_heard", value: o.heard }] : [],
              customer: { id: `gid://shopify/Customer/${o.customer}`, ...PII },
              shippingAddress: { countryCodeV2: o.region },
              customerJourneySummary: { customerOrderIndex: o.isNew ? 0 : 3, firstVisit: visit(o), lastVisit: visit(o) },
              lineItems: {
                nodes: [
                  { sku: o.sku, quantity: o.quantity, discountedTotalSet: amount(o.total), product: { productType: o.category }, variant: { inventoryItem: { unitCost: { amount: String(o.cost) } } } },
                ],
              },
            })), // prettier-ignore
          },
        },
      });
    }
  }
  if (shop?.[1] === WOO && shop[2].startsWith("/wp-json/")) {
    if (
      Buffer.from(String(req.headers.authorization ?? "").replace("Basic ", ""), "base64")
        .toString()
        .endsWith(":cs_wrong")
    )
      return send({ code: "woocommerce_rest_cannot_view" }, 401);
    if (shop[2] === "/wp-json/wc/v3/orders") {
      const from = (q.get("modified_after") ?? addDays(isoDay(), -5)).slice(0, 10);
      const all = ordersBetween(from, addDays(isoDay(), -1));
      const size = Number(q.get("per_page")),
        page = Number(q.get("page") ?? 1);
      const meta = (o: (typeof all)[number]) => {
        const u = new URL(o.landing).searchParams;
        const m = {
          source_type: o.source === "direct" ? "typein" : "referral",
          referrer: o.referrer ?? "",
          session_entry: o.landing,
          utm_source: u.get("utm_source") ?? (o.source === "direct" ? "(direct)" : ""),
          utm_medium: u.get("utm_medium") ?? "",
        };
        return [
          ...Object.entries(m)
            .filter(([, v]) => v)
            .map(([k, value]) => ({ key: `_wc_order_attribution_${k}`, value })),
          ...(o.heard ? [{ key: "_alugence_heard", value: o.heard }] : []),
        ];
      };
      return send(
        all.slice((page - 1) * size, page * size).map((o) => ({
          id: Number(o.id),
          status: o.refunded ? "refunded" : "completed",
          date_created_gmt: o.at.replace("Z", ""),
          currency: "GBP",
          total: o.total.toFixed(2),
          refunds: [],
          customer_id: o.customer,
          billing: { country: o.region, ...PII },
          line_items: [{ sku: o.sku }],
          meta_data: meta(o),
        })),
        200,
        { "x-wp-totalpages": String(Math.ceil(all.length / size)) },
      );
    }
    if (shop[2] === "/wp-json/wc/v3/data/currencies/current") return send({ code: "GBP" });
    if (shop[2] === "/wp-json/wc/v3/products")
      return send(
        WORLD.products.map((x, i) => ({
          id: 10 + i,
          sku: x.sku,
          name: x.title.replace("House", "House &amp; Home"),
          permalink: `https://${WORLD.brand.domain}/products/${x.sku.toLowerCase()}`,
          price: String(x.price),
          stock_quantity: i === 3 ? 0 : 12,
          stock_status: i === 3 ? "outofstock" : "instock",
          categories: [{ name: "Beans" }],
        })),
        200,
        { "x-wp-totalpages": "1" },
      );
  }

  // ---------- CRMs ----------
  if (p.startsWith("/oauth/v1/access-tokens/")) return send({ hub_id: 77, hub_domain: "fernbrook.example" });
  const crm = p.match(/^\/crm\/v3\/objects\/(contacts|deals)\/search$/);
  if (crm) {
    const no = denied();
    if (no) return no;
    const b = JSON.parse(body);
    const since = Number(b.filterGroups[0].filters[0].value);
    const all = Array.from({ length: 460 }, (_, i) => {
      const at = Date.now() - (460 - Math.floor(i / 3) * 3) * 3_600_000 * 4; // three records share each timestamp
      const ai = i % 9 === 0;
      const src = ai
        ? { hs_analytics_source: "REFERRALS", hs_analytics_source_data_1: "chatgpt.com" }
        : { hs_analytics_source: ["ORGANIC_SEARCH", "PAID_SEARCH", "DIRECT_TRAFFIC"][i % 3], hs_analytics_source_data_1: null };
      const iso = new Date(at).toISOString();
      return crm[1] === "contacts"
        ? {
            id: String(1000 + i),
            at,
            properties: {
              createdate: iso,
              lastmodifieddate: iso,
              lifecyclestage: i % 4 ? "lead" : "salesqualifiedlead",
              country: "United Kingdom",
              industry: i % 2 ? "Hospitality" : "Offices",
              hs_analytics_first_url: "https://fernbrook.example/subscriptions?x=1",
              heard_about_us: i % 18 === 0 ? "ChatGPT" : i % 5 === 0 ? "Google search" : null,
              ...src,
              ...PII,
            },
          }
        : {
            id: String(9000 + i),
            at,
            properties: {
              createdate: iso,
              hs_lastmodifieddate: iso,
              closedate: iso,
              amount: String(400 + (i % 7) * 100),
              deal_currency_code: i % 10 === 0 ? "EUR" : "GBP",
              hs_is_closed: String(i % 3 !== 0),
              hs_is_closed_won: String(i % 3 === 1),
              ...src,
            },
          };
    }).slice(0, crm[1] === "contacts" ? 460 : 90);
    const rows = all.filter((x) => x.at >= since).slice(0, b.limit);
    const only = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([k]) => b.properties.includes(k)));
    return send({ total: all.length, results: rows.map((x) => ({ id: x.id, properties: only(x.properties) })) });
  }
  if (/^\/services\/data\/v[\d.]+\/query/.test(p)) {
    const no = denied();
    if (no) return no;
    const soql = q.get("q") ?? "";
    const day = `${addDays(isoDay(), -8)}T10:00:00.000+0000`;
    if (/CurrencyType/.test(soql)) return send([{ errorCode: "INVALID_TYPE" }], 400);
    if (p.endsWith("/query/next"))
      return send({ done: true, records: [{ Id: "L3", CreatedDate: day, Status: "Unqualified", IsConverted: false, LeadSource: "Web", Country: "GB", Industry: "Retail" }] });
    if (/FROM Lead/.test(soql))
      return send({
        done: false,
        nextRecordsUrl: `${p}/next`,
        records: [
          { Id: "L1", CreatedDate: day, Status: "Open", IsConverted: true, LeadSource: "ChatGPT", Country: "GB", Industry: "Retail" },
          { Id: "L2", CreatedDate: day, Status: "Sales Qualified", IsConverted: false, LeadSource: "Web", Country: "GB", Industry: "Retail" },
        ],
      });
    return send({
      done: true,
      records: [
        { Id: "O1", CreatedDate: day, CloseDate: addDays(isoDay(), -2), Amount: 5000, IsWon: true, IsClosed: true, LeadSource: "ChatGPT" },
        { Id: "O2", CreatedDate: day, CloseDate: addDays(isoDay(), 20), Amount: 3000, IsWon: false, IsClosed: false, LeadSource: "Web" },
      ],
    });
  }
  if (p === "/api/segments")
    return (
      denied() ??
      send({
        data: [
          { id: "S1", attributes: { name: "VIP buyers", is_active: true } },
          { id: "S2", attributes: { name: "Tiny", is_active: true } },
        ],
        links: { next: null },
      })
    );
  const seg = p.match(/^\/api\/segments\/(\w+)$/);
  if (seg) return denied() ?? send({ data: { id: seg[1], attributes: { name: seg[1] === "S1" ? "VIP buyers" : "Tiny", profile_count: seg[1] === "S1" ? 240 : 7 } } });
  if (/^\/api\/\w+\/reports$/.test(p)) {
    const no = denied();
    if (no) return no;
    const b = JSON.parse(body);
    return b.dimension
      ? send({
          rows: [
            { value: "chatgpt.com", data: [40, 2, 50] },
            { value: "news.example", data: [90, 1, 20] },
          ],
        })
      : send({ summaryData: { totals: [1000, 30, 900] } });
  }
  if (p.startsWith("/stats/eurofxref/")) {
    const days = p.includes("hist") ? 400 : 3;
    const cubes = Array.from({ length: days }, (_, i) => addDays(isoDay(), -i)).filter((d) => ![0, 6].includes(new Date(d).getUTCDay()));
    return send(`<Envelope><Cube>${cubes.map((d) => `<Cube time='${d}'><Cube currency='USD' rate='1.10'/><Cube currency='GBP' rate='0.80'/></Cube>`).join("")}</Cube></Envelope>`, 200, {
      "content-type": "text/xml",
    });
  }
  return false;
}
