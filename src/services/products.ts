import { selectAll } from "css-select";
import type { AnyNode, Element } from "domhandler";
import { bots } from "@/lib/config";
import { db, json, type Row } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { FEED_CHECKS, type FeedGap } from "@/lib/feed";
import { addDays, isoDay } from "@/lib/format";
import { pool } from "@/lib/http";
import { type Rate, rate } from "@/lib/metrics";
import { type Fetched, safeFetch } from "@/lib/net";
import { readPage } from "@/lib/page";
import { allNodes, checkPage, typesOf } from "@/lib/page-checks";
import { robotsAllow } from "@/lib/robots";
import { assertCanWrite, type Ctx, read } from "./context";
import type { Filter } from "./measure";
import { spendMeter } from "./quota";
import { robotsOf } from "./site";

type Period = Pick<Filter, "from" | "to"> & { engine?: string };
// ---------- shopping answers ----------
export type ShelfRow = {
  id: string;
  sku: string;
  title: string;
  url: string | null;
  price: number | null;
  currency: string | null;
  availability: string | null;
  shown: Rate;
  position: number | null;
  low: number | null;
  high: number | null;
  shownCurrency: string | null;
  merchants: string[];
  engines: string[];
};
export type Shelf = {
  answers: number;
  products: number;
  yours: ShelfRow[];
  others: { title: string; times: number; merchant: string | null; price: number | null; currency: string | null; position: number }[];
  merchants: { name: string; times: number; own: boolean }[];
  searches: { query: string; times: number; own: number }[];
};
/** P48: which products assistants show when people ask what to buy, at what price, from which shop, and in what place. */
export async function shelf(ctx: Ctx, f: Period): Promise<Shelf> {
  return read(ctx, async (tx) => {
    const scope = tx`m.project_id = ${ctx.projectId} and m.seen_on between ${f.from} and ${f.to} ${f.engine ? tx`and m.engine = ${f.engine}` : tx``}`;
    const [n] =
      await tx`select count(distinct m.answer_id)::int as answers, count(*)::int as shown, (select count(*)::int from products where project_id = ${ctx.projectId}) as products from product_mentions m where ${scope}`;
    const yours = await tx`select p.id, p.sku, p.title, p.url, p.price::float, p.currency, p.availability, count(distinct m.answer_id)::int as times, avg(m.position)::float as position,
        min(m.price)::float as low, max(m.price)::float as high, min(m.currency) as "shownCurrency", array_remove(array_agg(distinct m.merchant), null) as merchants, array_remove(array_agg(distinct m.engine), null) as engines
      from products p left join product_mentions m on m.product_id = p.id and ${scope} where p.project_id = ${ctx.projectId} group by p.id order by times desc, p.title limit 200`;
    const others =
      await tx`select min(m.title) as title, count(distinct m.answer_id)::int as times, mode() within group (order by m.merchant) as merchant, percentile_cont(0.5) within group (order by m.price)::float as price, min(m.currency) as currency, avg(m.position)::float as position
      from product_mentions m where ${scope} and m.product_id is null group by lower(m.title) order by 2 desc, 1 limit 25`;
    const merchants =
      await tx`select m.merchant as name, count(*)::int as times, lower(m.merchant) = lower(${ctx.project.name}) or bool_or(position(${ctx.project.domain} in lower(m.merchant)) > 0) as own
      from product_mentions m where ${scope} and m.merchant is not null group by m.merchant order by 2 desc limit 15`;
    const searches = await tx`select m.fanout_query as query, count(distinct m.answer_id)::int as times, count(distinct m.answer_id) filter (where m.product_id is not null)::int as own
      from product_mentions m where ${scope} and m.fanout_query is not null group by 1 order by 2 desc limit 25`;
    return {
      answers: n.answers,
      products: n.products,
      yours: yours.map(({ times, ...r }) => ({ ...r, shown: rate(times, n.answers) })) as unknown as ShelfRow[],
      others: [...others] as unknown as Shelf["others"],
      merchants: [...merchants] as unknown as Shelf["merchants"],
      searches: [...searches] as unknown as Shelf["searches"],
    };
  });
}
export type WrongPrice = {
  sku: string;
  title: string;
  kind: "price" | "stock";
  shown: string;
  yours: string;
  currency: string | null;
  merchant: string | null;
  engine: string;
  times: number;
  last: string;
  answerId: string;
};
/** Answers that show a price, or offer a product, that does not match the shop. Another shop's own price is not an error, so only your listings count. */
export const wrongPrices = async (ctx: Ctx, f: Period): Promise<WrongPrice[]> =>
  (await read(
    ctx,
    (tx) => tx`with m as (select m.*, p.sku, p.title as ours, p.price as own_price, p.availability,
          (m.merchant is null or lower(m.merchant) = lower(${ctx.project.name}) or position(${ctx.project.domain} in lower(m.merchant)) > 0 or position(${ctx.project.domain} in lower(coalesce(m.url, ''))) > 0) as mine
        from product_mentions m join products p on p.id = m.product_id where m.project_id = ${ctx.projectId} and m.seen_on between ${f.from} and ${f.to} ${f.engine ? tx`and m.engine = ${f.engine}` : tx``})
      select sku, ours as title, 'price' as kind, price::text as shown, own_price::text as yours, currency, min(merchant) as merchant, engine, count(distinct answer_id)::int as times, max(seen_on)::text as last, (array_agg(answer_id order by seen_on desc))[1] as "answerId"
        from m where mine and price is not null and own_price is not null and abs(price - own_price) > greatest(0.01, own_price * 0.01) and currency = (select currency from products x where x.project_id = ${ctx.projectId} and x.sku = m.sku)
        group by sku, ours, price, own_price, currency, engine
      union all select sku, ours, 'stock', 'Offered for sale', availability, null, min(merchant), engine, count(distinct answer_id)::int, max(seen_on)::text, (array_agg(answer_id order by seen_on desc))[1]
        from m where mine and availability = 'out of stock' group by sku, ours, availability, engine
      order by times desc, last desc limit 100`,
  )) as unknown as WrongPrice[];

export type GapCount = FeedGap & { products: number; examples: string[] };
/** What is missing from the product list, worst first. */
export async function feedGaps(ctx: Ctx): Promise<{ total: number; ready: number; gaps: GapCount[]; sources: string[]; updated: Date | null }> {
  const rows = await read(
    ctx,
    (tx) =>
      tx`select sku, title, brand, url, gtin, mpn, price, currency, availability, category, description, image_url, shipping, source, updated_at from products where project_id = ${ctx.projectId} limit 50000`,
  );
  const weight = { high: 3, medium: 2, low: 1 };
  const gaps = FEED_CHECKS.map(({ fails, ...c }) => {
    const bad = rows.filter((r) => fails(r));
    return { ...c, products: bad.length, examples: bad.slice(0, 5).map((r) => r.title as string) };
  })
    .filter((g) => g.products)
    .sort((a, b) => weight[b.severity] - weight[a.severity] || b.products - a.products);
  const must = FEED_CHECKS.filter((c) => c.severity === "high");
  return {
    total: rows.length,
    ready: rows.filter((r) => !must.some((c) => c.fails(r))).length,
    gaps,
    sources: [...new Set(rows.map((r) => r.source as string))],
    updated: rows.reduce<Date | null>((d, r) => (!d || r.updated_at > d ? r.updated_at : d), null),
  };
}

// ---------- can a shopping agent buy from you? ----------
export type AgentCheck = { id: string; label: string; result: "pass" | "warn" | "fail" | "manual"; found: string; fix: string; weight: number };
const SHOPPERS = ["ChatGPT-User", "OAI-SearchBot", "Perplexity-User", "Claude-User", "Googlebot"];
const HUMAN_WALL = /just a moment|attention required|verify you are human|captcha|challenge-platform/i;

/** P49: follows the steps a shopping agent takes, up to the basket. It never buys, signs in or fills in a form. */
export async function shoppingAudit(ctx: Ctx, input = ""): Promise<string> {
  assertCanWrite(ctx);
  let url = input.trim();
  if (!url) {
    const [p] = await read(
      ctx,
      (tx) => tx`select url from products where project_id = ${ctx.projectId} and url is not null and availability is distinct from 'out of stock' order by updated_at desc limit 1`,
    );
    if (!p) throw new UserError("Enter the address of one of your product pages.");
    url = p.url;
  }
  if (!/^https?:\/\//.test(url)) url = `https://${url}`;
  await spendMeter(ctx, "page_audits", 1, ctx.access.plan.pageAudits, "You have used all of this month's page checks.");
  const page = await safeFetch(url);
  const origin = new URL(page.url).origin;
  const [{ robots }, cart, ucp] = await Promise.all([
    robotsOf(origin),
    firstOf(origin, ["/cart", "/basket"]),
    safeFetch(`${origin}/.well-known/ucp`, { maxBytes: 200_000, timeoutMs: 8000 }).catch(() => null),
  ]);
  const p = readPage(page.body, page.url);
  const report = checkPage({ url: page.url, status: page.status, headers: page.headers, body: page.body, ms: page.ms, redirects: page.redirects, robots, inSitemap: null });
  const nodes = allNodes(p.schema);
  const of = (t: string) => nodes.filter((n) => typesOf(n).includes(t));
  const offer = [...of("Offer"), ...of("AggregateOffer")][0];
  const path = new URL(page.url).pathname;
  const shut = SHOPPERS.filter((b) => !robotsAllow(robots, b, path).allowed);
  const buttons = selectAll<AnyNode, Element>("button, input[type=submit], a[role=button], form[action*=cart] *", p.doc);
  const label = (e: Element) => `${e.attribs.value ?? ""} ${e.attribs["aria-label"] ?? ""} ${readPage(`<body>${text(e)}</body>`).text}`;
  const buy = buttons.find((e) => /add to (?:cart|basket|bag)|buy now|subscribe/i.test(label(e)));
  const fields = selectAll<AnyNode, Element>("select, input:not([type=hidden]):not([type=submit]):not([type=button])", p.doc);
  const named = fields.filter(
    (e) => e.attribs["aria-label"] || e.attribs["aria-labelledby"] || (e.attribs.id && selectAll<AnyNode, Element>(`label[for="${e.attribs.id.replace(/["\\]/g, "")}"]`, p.doc).length) || inLabel(e),
  );
  const link = (re: RegExp) => p.links.find((l) => re.test(`${l.text} ${new URL(l.href).pathname}`));
  const returns = link(/return|refund/i),
    ship = link(/deliver|shipping|postage/i);
  const wall = HUMAN_WALL.test(page.body.slice(0, 30_000));
  const checks: AgentCheck[] = [
    {
      id: "allowed",
      label: "Assistants may open the page",
      weight: 3,
      result: shut.length ? "fail" : "pass",
      found: shut.length ? `robots.txt keeps out ${shut.join(", ")}.` : "robots.txt lets them in.",
      fix: "Allow these visitors in robots.txt. They act for a person who asked.",
    },
    {
      id: "wall",
      label: "No “prove you are human” page",
      weight: 3,
      result: wall || [401, 403, 429].includes(page.status) ? "fail" : "pass",
      found: wall ? "The page asked us to prove we are human." : `The page answered with code ${page.status}.`,
      fix: "Ask whoever runs your firewall to let known AI visitors reach product pages.",
    },
    {
      id: "price",
      label: "Price is in the page itself",
      weight: 3,
      result: /[£$€]\s?\d|\d\s?(?:GBP|USD|EUR)/.test(p.text) ? "pass" : "fail",
      found: /[£$€]\s?\d/.test(p.text) ? "We can read the price without running scripts." : "We could not read a price without running scripts.",
      fix: "Send the price in the page's HTML.",
    },
    {
      id: "offer",
      label: "Price and stock in the product data",
      weight: 3,
      result: offer?.price !== undefined || offer?.lowPrice !== undefined ? (offer?.availability ? "pass" : "warn") : "fail",
      found: offer ? (offer.availability ? "Both are there." : "The price is there and the stock status is not.") : "There is no offer in the page's structured data.",
      fix: "Add Product data with an Offer: price, currency and availability.",
    },
    {
      id: "match",
      label: "Data and page agree on price",
      weight: 3,
      result: (report.checks.find((c) => c.id === "offer_match")?.result ?? "warn") as AgentCheck["result"],
      found: report.checks.find((c) => c.id === "offer_match")?.found ?? "There is no price in the data to compare.",
      fix: "Make the two match, so an assistant does not promise the wrong price.",
    },
    {
      id: "id",
      label: "Barcode or part number in the data",
      weight: 2,
      result: nodes.some((n) => ["gtin", "gtin8", "gtin12", "gtin13", "gtin14", "mpn", "sku"].some((k) => n[k])) ? "pass" : "warn",
      found: nodes.some((n) => n.gtin || n.gtin13 || n.gtin12) ? "The barcode is there." : nodes.some((n) => n.sku || n.mpn) ? "A part number is there. A barcode is better." : "Neither is there.",
      fix: "Add the barcode (GTIN) to your Product data.",
    },
    {
      id: "buy",
      label: "A clear add-to-basket button",
      weight: 3,
      result: buy ? "pass" : "fail",
      found: buy ? "We found a real button with plain words on it." : "We found no button an agent could recognise.",
      fix: "Use a real button that says “Add to basket”, present before scripts run.",
    },
    {
      id: "choices",
      label: "Size and quantity choices have labels",
      weight: 2,
      result: !fields.length || named.length === fields.length ? "pass" : "warn",
      found: fields.length ? `${named.length} of ${fields.length} fields on the page have a label.` : "There is nothing to choose on this page.",
      fix: "Give every field a label. It helps screen readers too.",
    },
    {
      id: "basket",
      label: "Basket opens without signing in",
      weight: 2,
      result: !cart ? "warn" : HUMAN_WALL.test(cart.body.slice(0, 30_000)) || [401, 403].includes(cart.status) || /\/(login|signin|account)/.test(cart.url) ? "fail" : "pass",
      found: cart ? `The basket page answered with code ${cart.status}.` : "We could not find a basket page at /cart or /basket.",
      fix: "Let people reach the basket without an account.",
    },
    {
      id: "delivery",
      label: "Delivery details are easy to find",
      weight: 2,
      result: of("OfferShippingDetails").length ? "pass" : ship ? "warn" : "fail",
      found: of("OfferShippingDetails").length ? "They are in the product data." : ship ? "There is a link to a delivery page. They are not in the product data." : "We found no delivery details.",
      fix: "Add delivery cost and time to the product data, and link to a delivery page.",
    },
    {
      id: "returns",
      label: "Returns policy is easy to find",
      weight: 2,
      result: of("MerchantReturnPolicy").length ? "pass" : returns ? "warn" : "fail",
      found: of("MerchantReturnPolicy").length ? "It is in the product data." : returns ? "There is a link to a returns page. It is not in the product data." : "We found no returns policy.",
      fix: "Add a return policy to the product data, and link to the page.",
    },
    {
      id: "ucp",
      label: "Lets assistants check out directly",
      weight: 0,
      result: ucp?.status === 200 && isJson(ucp.body) ? "pass" : "warn",
      found: ucp?.status === 200 && isJson(ucp.body) ? "You publish a Universal Commerce Protocol profile." : "There is no Universal Commerce Protocol profile at /.well-known/ucp.",
      fix: "Optional and new. Ask your shop platform whether it supports buying inside AI Mode, Gemini and ChatGPT.",
    },
    {
      id: "guest",
      label: "People can pay as a guest",
      weight: 0,
      result: "manual",
      found: "We do not go past the basket, so please check this one yourself.",
      fix: "Place a test order without an account. Count the steps and note any pop-ups.",
    },
  ];
  const counted = checks.filter((c) => c.weight && c.result !== "manual");
  const score = Math.round((counted.reduce((s, c) => s + c.weight * (c.result === "pass" ? 1 : c.result === "warn" ? 0.5 : 0), 0) / counted.reduce((s, c) => s + c.weight, 0)) * 100);
  const [a] = await db()`insert into audits (organisation_id, project_id, kind, target, status, score, summary, created_by, finished_at)
    values (${ctx.organisationId}, ${ctx.projectId}, 'shopping_agent', ${page.url}, 'done', ${score}, ${json(db(), { checks })}, ${ctx.userId}, now()) returning id`;
  return a.id;
}
const text = (e: Element): string => e.children.map((c) => ("data" in c ? String(c.data) : "children" in c ? text(c as Element) : "")).join(" ");
const inLabel = (e: Element): boolean => {
  for (let n = e.parent; n; n = n.parent) if ("name" in n && (n as Element).name === "label") return true;
  return false;
};
const isJson = (s: string): boolean => {
  try {
    return typeof JSON.parse(s) === "object";
  } catch {
    return false;
  }
};
async function firstOf(origin: string, paths: string[]): Promise<Fetched | null> {
  for (const p of paths) {
    const r = await safeFetch(origin + p, { maxBytes: 300_000, timeoutMs: 10_000 }).catch(() => null);
    if (r && r.status !== 404) return r;
  }
  return null;
}
export const lastShoppingAudit = async (ctx: Ctx): Promise<Row | null> =>
  (await read(ctx, (tx) => tx`select * from audits where project_id = ${ctx.projectId} and kind = 'shopping_agent' order by created_at desc limit 1`))[0] ?? null;

// ---------- adverts in answers, and places to advertise ----------
export type SeenAd = {
  advertiser: string | null;
  domain: string | null;
  title: string;
  snippet: string | null;
  url: string | null;
  times: number;
  prompts: string[];
  engines: string[];
  first: string;
  last: string;
  rival: string | null;
  own: boolean;
};
/** P50: every advert seen beside an answer to a tracked question. */
export async function adLibrary(ctx: Ctx, f: Period, o: { search?: string } = {}): Promise<{ ads: SeenAd[]; answersWithAds: number; answers: number }> {
  return read(ctx, async (tx) => {
    const scope = tx`a.project_id = ${ctx.projectId} and a.seen_on between ${f.from} and ${f.to} ${f.engine ? tx`and a.engine = ${f.engine}` : tx``}`;
    const ads =
      await tx`select min(a.advertiser) as advertiser, a.domain, a.title, min(a.snippet) as snippet, min(a.url) as url, count(distinct a.answer_id)::int as times, array_agg(distinct p.text) as prompts, array_agg(distinct a.engine) as engines,
        min(a.seen_on)::text as first, max(a.seen_on)::text as last,
        (select b.name from brands b where b.project_id = ${ctx.projectId} and b.kind = 'competitor' and a.domain is not null and exists (select 1 from unnest(b.domains) d where a.domain = d or a.domain like '%.' || d) limit 1) as rival,
        coalesce(a.domain = ${ctx.project.domain} or a.domain like ${`%.${ctx.project.domain}`}, false) as own
      from ad_observations a join prompts p on p.id = a.prompt_id where ${scope} and a.shown ${o.search ? tx`and (a.title ilike ${`%${o.search}%`} or a.advertiser ilike ${`%${o.search}%`} or a.domain ilike ${`%${o.search}%`})` : tx``}
      group by a.domain, a.title order by times desc, last desc limit 200`;
    const [n] =
      await tx`select (select count(distinct answer_id)::int from ad_observations a where ${scope}) as with_ads, (select count(*)::int from answers x where x.project_id = ${ctx.projectId} and x.answered_on between ${f.from} and ${f.to} and x.has_answer ${f.engine ? tx`and x.engine = ${f.engine}` : tx``}) as answers`;
    return { ads: [...ads] as unknown as SeenAd[], answersWithAds: n.with_ads, answers: n.answers };
  });
}
export type Placement = { domain: string; links: number; prompts: number; google: boolean | null; sellers: number; contact: string | null; checkedAt: string | null };
const ADS_DAYS = 30;
/** P67: websites AI links to that sell advertising. We read each site's public ads.txt and look for an advertising page. We never buy anything. */
export async function placements(ctx: Ctx, f: Period, limit = 40): Promise<Placement[]> {
  const rows = await read(
    ctx,
    (tx) => tx`select c.domain, count(*)::int as links, count(distinct c.prompt_id)::int as prompts, k.payload, k.fetched_at from citations c left join research_ads k on k.domain = c.domain
      where c.project_id = ${ctx.projectId} and c.answered_on between ${f.from} and ${f.to} and c.source_type in ('editorial','review','forum','video','reference','other') group by c.domain, k.payload, k.fetched_at order by 2 desc limit ${limit}`,
  );
  return rows.map((r) => ({
    domain: r.domain,
    links: r.links,
    prompts: r.prompts,
    google: r.payload?.google ?? null,
    sellers: r.payload?.sellers ?? 0,
    contact: r.payload?.contact ?? null,
    checkedAt: r.fetched_at?.toISOString() ?? null,
  }));
}
export async function checkPlacements(ctx: Ctx): Promise<number> {
  assertCanWrite(ctx);
  const todo = (await placements(ctx, { from: addDays(isoDay(), -27), to: isoDay() })).filter((p) => !p.checkedAt || Date.parse(p.checkedAt) < Date.now() - ADS_DAYS * 86_400_000).slice(0, 25);
  await pool(todo, 5, async (p) => {
    const [ads, home] = await Promise.all([
      safeFetch(`https://${p.domain}/ads.txt`, { maxBytes: 400_000, timeoutMs: 10_000 }).catch(() => null),
      safeFetch(`https://${p.domain}/`, { maxBytes: 1_500_000, timeoutMs: 12_000 }).catch(() => null),
    ]);
    const payload = { ...readAdsTxt(ads?.status === 200 ? ads.body : ""), contact: home?.status === 200 ? adPage(home) : null, read: Boolean(ads || home) };
    await db()`insert into research_ads (domain, payload) values (${p.domain}, ${json(db(), payload)}) on conflict (domain) do update set payload = excluded.payload, fetched_at = now()`;
  });
  return todo.length;
}
/** ads.txt lists who may sell a website's advertising space. A google.com line means Google Ads can place adverts there. */
export function readAdsTxt(body: string): { google: boolean; sellers: number } {
  const sellers = new Set<string>();
  if (!/^\s*</.test(body))
    for (const line of body.split("\n")) {
      const [host, account, type] = line
        .replace(/#.*/, "")
        .split(",")
        .map((x) => x.trim().toLowerCase());
      if (host && account && /^(direct|reseller)/.test(type ?? "") && /^[\w.-]+\.\w+$/.test(host)) sellers.add(host);
    }
  return { google: sellers.has("google.com"), sellers: sellers.size };
}
const adPage = (home: Fetched): string | null =>
  readPage(home.body, home.url).links.find((l) => /\b(advertis(?:e|ing)|media (?:kit|pack)|partner with us|sponsor(?:ship)?)\b/i.test(l.text) && !/policy|choices|preferences/i.test(l.text))?.href ??
  null;
export const AI_VISITORS = bots.filter((b) => b.purpose === "user").map((b) => b.token);
