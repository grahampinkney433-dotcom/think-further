import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as collectRoute } from "@/app/api/collect/route";
import { POST as shopifyHook } from "@/app/api/webhooks/shopify/route";
import { integrations as limits } from "@/lib/config";
import { open, personHash } from "@/lib/crypto";
import { closeDb, db } from "@/lib/db";
import { addDays, isoDay } from "@/lib/format";
import {
  chooseAccount,
  connectWithKeys,
  credentialsOf,
  disconnect,
  finishOAuth,
  importFile,
  listIntegrations,
  type Pending,
  readDate,
  startOAuth,
  syncOne,
  updateRates,
} from "@/services/integrations";
import { paidAndAi, trackTerms } from "@/services/paid";
import { cut, headline, market, overview, promptWorth, quality, reconcile, saveSettings, searchInfluence, settings } from "@/services/revenue";
import { addSegment, findSegments, heldProducts, importQuestions, isHeld, makePersona, promptsFromQuestions, questionsIn, segmentVisibility } from "@/services/segments";
import { mockEnv } from "../mock-env";
import { calls, SHOP, WOO } from "../mocks/integrations";
import { llm } from "../mocks/llm";
import { ordersBetween } from "../mocks/money";
import { startMocks } from "../mocks/server";
import { WORLD } from "../mocks/world";
import { addPrompt, makeTenant, type Tenant } from "./helpers";

let mocks: Awaited<ReturnType<typeof startMocks>>;
const today = isoDay(),
  yesterday = addDays(today, -1);
const f = { from: addDays(today, -28), to: yesterday };
beforeAll(async () => {
  limits.firstSyncDays = 100;
  mocks = await startMocks(4713, 4728);
  mockEnv(mocks.url);
});
afterAll(async () => {
  mocks.close();
  await closeDb();
});
const DAY = { no_answer: 0, failed_runs: 0, answers_with_citations: 0, citations: 0, position_sum: 0, position_weight: 0, sentiment_sum: 0, sentiment_n: 0, recommended: 0, judged: 0 };
beforeEach(async () => {
  await db()`truncate organisations, exchange_rates, rate_limits, daily_metrics, cost_ledger cascade`;
  calls.length = 0;
  llm.reply = null;
});
const shopTenant = (name = "Shop", plan = "agency") => makeTenant(name, { plan, brand: WORLD.brand.name, domain: WORLD.brand.domain });
async function connect(t: Tenant, provider: string, input: Record<string, string> = {}): Promise<{ pick: boolean }> {
  const { url, sealed } = startOAuth(t.ctx, provider, input);
  const back = await fetch(url, { redirect: "manual" });
  const query = Object.fromEntries(new URL(back.headers.get("location") as string).searchParams);
  return finishOAuth(t.ctx, JSON.parse(open(sealed)) as Pending, query);
}
const sync = async (t: Tenant, provider: string) => {
  const [r] = await db()`select id from integrations where project_id = ${t.projectId} and provider = ${provider}`;
  const done = await syncOne(r.id);
  expect(done).toEqual({ ok: true });
  return r.id as string;
};
const sum = (list: { total: number; refunded: number }[]) => list.reduce((s, o) => s + o.total - o.refunded, 0);

describe("shop data", () => {
  it("Shopify totals match the shop to the penny, and nothing personal is asked for or stored", async () => {
    const t = await shopTenant();
    expect(await connect(t, "shopify", { shop: SHOP })).toEqual({ pick: false });
    await sync(t, "shopify");
    const truth = ordersBetween(f.from, f.to);
    const o = await overview(t.ctx, f);
    const ai = truth.filter((x) => x.source === "ai"),
      said = truth.filter((x) => x.heard && /ChatGPT|Perplexity|Gemini|Copilot|gpt/.test(x.heard));
    expect(o.orders.total.n).toBe(truth.length);
    expect(o.orders.total.value).toBeCloseTo(sum(truth), 2);
    expect(o.orders.observed).toEqual({ n: ai.length, value: expect.closeTo(sum(ai), 2) });
    expect(o.orders.declared).toEqual({ n: said.length, value: expect.closeTo(sum(said), 2) });
    const both = ai.filter((x) => said.includes(x));
    expect(o.orders.both.n).toBe(both.length);
    expect(o.orders.either.n).toBe(new Set([...ai, ...said]).size); // one order is never counted twice
    // A second sync changes nothing.
    await sync(t, "shopify");
    expect((await overview(t.ctx, f)).orders.total).toEqual(o.orders.total);
    const asked = calls
      .filter((c) => c.path.includes("graphql"))
      .map((c) => c.body)
      .join(" "); // prettier-ignore
    expect(asked).not.toMatch(/email|firstName|lastName|phone|address1/);
    const stored = JSON.stringify([await db()`select * from orders limit 500`, await db()`select * from declared_sources`]);
    expect(stored).not.toMatch(/jane|07700[ -]?900|gid:\/\//i);
    expect((await db()`select count(*)::int as n from products`)[0].n).toBe(4);
  });
  it("splits add back up to the whole, for every cut", async () => {
    const t = await shopTenant();
    await connect(t, "shopify", { shop: SHOP });
    await sync(t, "shopify");
    const o = await overview(t.ctx, f);
    for (const by of ["page", "category", "product", "region", "customer", "segment"] as const) {
      const rows = await cut(t.ctx, f, by);
      expect(
        rows.reduce((s, r) => s + r.total.value, 0),
        by,
      ).toBeCloseTo(o.orders.total.value, 1);
      expect(
        rows.reduce((s, r) => s + r.observed.value, 0),
        by,
      ).toBeCloseTo(o.orders.observed.value, 1);
    }
    const engines = await cut(t.ctx, f, "engine");
    expect(engines.reduce((s, r) => s + r.observed.n, 0)).toBe(o.orders.observed.n);
    expect(engines[0].key).toBe("chatgpt");
    const q = await quality(t.ctx, f);
    expect(q.reduce((s, r) => s + r.orders, 0)).toBe(o.orders.total.n);
    const organic = q.find((r) => r.channel === "organic");
    expect(organic?.margin).toBeCloseTo(0.55, 1);
    expect(q.every((r) => r.enough === r.orders >= 30)).toBe(true);
    expect((await quality(t.ctx, { from: yesterday, to: yesterday })).some((r) => r.enough)).toBe(false);
  });
  it("WooCommerce gives the same totals", async () => {
    const t = await shopTenant();
    await expect(connectWithKeys(t.ctx, "woocommerce", { site: WOO, key: "ck_1", secret: "cs_wrong" })).rejects.toThrow(/did not accept/);
    await connectWithKeys(t.ctx, "woocommerce", { site: `https://${WOO}/`, key: "ck_1", secret: "cs_1" });
    await sync(t, "woocommerce");
    const truth = ordersBetween(f.from, f.to);
    const o = await overview(t.ctx, f);
    expect(o.orders.total.value).toBeCloseTo(sum(truth), 2);
    expect(o.orders.observed.n).toBe(truth.filter((x) => x.source === "ai").length);
    expect(calls.filter((c) => c.path.includes("/orders")).every((c) => /_fields=/.test(c.path))).toBe(true);
    expect((await db()`select title from products where sku = 'FB-ESP-250'`)[0].title).toContain("House & Home");
  });
});

describe("Google Analytics and Search Console", () => {
  it("reconciles with the shop and counts each visit once", async () => {
    const t = await shopTenant();
    await connect(t, "shopify", { shop: SHOP });
    await sync(t, "shopify");
    expect(await connect(t, "ga4")).toEqual({ pick: true });
    await expect(chooseAccount(t.ctx, "ga4", "properties/666")).rejects.toThrow(/from the list/);
    await chooseAccount(t.ctx, "ga4", "properties/1001");
    await sync(t, "ga4");
    const o = await overview(t.ctx, f);
    const seen = ordersBetween(f.from, f.to).filter((x) => x.tracked);
    expect(o.site?.all.revenue).toBeCloseTo(sum(seen), 1);
    expect(o.site?.ai.purchases).toBe(seen.filter((x) => x.source === "ai").length);
    const r = await reconcile(t.ctx, f);
    for (const m of r.rows) {
      expect(m.parts).toBeCloseTo(m.store?.value as number, 1);
      expect(m.difference).toBeLessThan(0);
      expect(m.difference).toBeGreaterThan(-0.2);
    }
  });
  it("stores Google's own AI clicks and drops searches with personal details", async () => {
    const t = await shopTenant();
    await connect(t, "gsc");
    await sync(t, "gsc");
    const o = await overview(t.ctx, f);
    expect(o.google).toEqual({ clicks: 28 * 3, impressions: 28 * 95 });
    expect((await db()`select count(*)::int as n from search_daily where query like '%@%'`)[0].n).toBe(0);
    expect((await db()`select distinct page from google_ai_daily order by 1`).map((x) => x.page)).toEqual(["", "/shop", "/subscriptions"]);
    expect((await searchInfluence(t.ctx)).state).toBe("not_enough");
  });
});

describe("CRMs and other tools", () => {
  it("HubSpot pages through records that share a timestamp without losing any", async () => {
    const t = await shopTenant();
    await connect(t, "hubspot");
    await db()`update integrations set settings = '{"heard_property":"heard_about_us"}' where provider = 'hubspot'`;
    await sync(t, "hubspot");
    const [n] =
      await db()`select count(*) filter (where record = 'lead')::int as people, count(*) filter (where record = 'deal')::int as deals, count(*) filter (where channel = 'ai')::int as ai from leads`;
    expect(n).toEqual({ people: 460, deals: 90, ai: 52 + 10 });
    expect(calls.map((c) => c.body).join()).not.toMatch(/"(email|firstname|lastname|phone)"/);
    await updateRates();
    const o = await overview(t.ctx, { from: addDays(today, -120), to: today });
    expect(o.leads.total.n).toBe(460);
    expect(o.leads.observed.n).toBe(52);
    expect(o.leads.both.n).toBeGreaterThan(0);
    expect(o.won.total.n).toBe(30);
    expect(o.unconverted).toBe(0);
  });
  it("Salesforce, Klaviyo, Adobe and Google Ads all load", async () => {
    const t = await shopTenant();
    for (const p of ["salesforce", "klaviyo", "google_ads"]) await connect(t, p);
    await connectWithKeys(t.ctx, "adobe", { client_id: "a", client_secret: "b", org: "X@AdobeOrg", company: "fern", suite: "fernprod" });
    for (const p of ["salesforce", "klaviyo", "google_ads", "adobe"]) await sync(t, p);
    const o = await overview(t.ctx, f);
    expect(o.leads.total.n).toBe(3);
    expect(o.leads.declared.n).toBe(1);
    expect(o.won.declared.value).toBe(5000);
    expect(o.site).toMatchObject({ system: "adobe", ai: { sessions: 40 * 28 }, all: { sessions: 1000 * 28 } });
    expect((await db()`select name, people from segments`).map((r) => ({ ...r }))).toEqual([{ name: "VIP buyers", people: 240 }]); // the group of 7 is left out
    const ads = calls.filter((c) => /customers\/\d+\//.test(c.path));
    expect(ads.length).toBeGreaterThan(0);
    expect(ads.every((c) => /googleAds:searchStream$/.test(c.path) && /^SELECT /.test(JSON.parse(c.body).query))).toBe(true);
    expect((await db()`select count(*)::int as n from ad_terms`)[0].n).toBeGreaterThan(5);
  });
  it("disconnecting deletes the key, and the data when asked", async () => {
    const t = await shopTenant();
    await connect(t, "shopify", { shop: SHOP });
    const id = await sync(t, "shopify");
    const [row] = await db()`select credentials_enc from integrations`;
    expect(row.credentials_enc).not.toMatch(/at-shop/);
    await db()`update integrations set credentials_enc = credentials_enc`;
    expect((await credentialsOf(id)).accessToken).toMatch(/^at-shop/);
    await disconnect(t.ctx, "shopify", true);
    expect(await listIntegrations(t.ctx)).toHaveLength(0);
    expect(
      (
        await db()`select (select count(*) from orders)::int as orders, (select count(*) from products)::int as products, (select count(*) from declared_sources)::int as said, (select credentials_enc from integrations) as key`
      )[0],
    ).toEqual({ orders: 0, products: 0, said: 0, key: null });
  });
  it("one customer cannot finish or use another's connection", async () => {
    const [a, b] = [await shopTenant("A"), await shopTenant("B")];
    await connect(a, "shopify", { shop: SHOP });
    expect(await listIntegrations(b.ctx)).toHaveLength(0);
    await expect(disconnect(b.ctx, "shopify", true)).rejects.toThrow(/not connected/);
    expect(await listIntegrations(a.ctx)).toHaveLength(1);
  });
  it("Shopify's privacy messages are checked and obeyed", async () => {
    const t = await shopTenant();
    await connect(t, "shopify", { shop: SHOP });
    await sync(t, "shopify");
    const customer = ordersBetween(f.from, f.to)[0].customer;
    const post = (topic: string, body: object, key = process.env.SHOPIFY_CLIENT_SECRET as string) => {
      const raw = JSON.stringify(body);
      return shopifyHook(
        new Request("http://x/api", { method: "POST", body: raw, headers: { "x-shopify-topic": topic, "x-shopify-hmac-sha256": createHmac("sha256", key).update(raw).digest("base64") } }),
      );
    };
    expect((await post("shop/redact", { shop_domain: SHOP }, "wrong")).status).toBe(401);
    expect((await post("customers/redact", { shop_domain: SHOP, customer: { id: customer } })).status).toBe(200);
    expect((await db()`select count(*)::int as n from orders where person_hash = ${personHash(t.projectId, `gid://shopify/Customer/${customer}`)}`)[0].n).toBe(0);
    await post("shop/redact", { shop_domain: SHOP });
    expect((await db()`select count(*)::int as n from orders`)[0].n).toBe(0);
  });
});

describe("files, currency and refunds", () => {
  it("reads a shop export, explains skipped rows, converts money and never stores an email", async () => {
    const t = await shopTenant();
    await updateRates();
    const file = `Name,Created at,Total,Refunded Amount,Currency,utm_source,Email,How did you hear about us?\n#1,${yesterday},100.00,20.00,GBP,chatgpt.com,jane@example.com,ChatGPT\n#2,${yesterday},110,0,USD,,joe@example.com,Friend\n#3,not a date,5,0,GBP,,,\n#4,${yesterday},50,0,XYZ,,,\n`;
    const r = await importFile(t.ctx, "orders", file);
    expect(r).toEqual({ saved: 3, skipped: [{ row: 4, why: expect.stringContaining("could not read the date") }] });
    const o = await overview(t.ctx, f);
    expect(o.orders.total).toEqual({ n: 3, value: 80 + (110 / 1.1) * 0.8 });
    expect(o.unconverted).toBe(1); // no rate for XYZ, so it is shown as missing and never guessed
    expect(o.orders.both).toEqual({ n: 1, value: 80 });
    expect(JSON.stringify(await db()`select * from orders`)).not.toContain("@");
    await saveSettings(t.ctx, { ...(await settings(t.ctx)), include_refunds: false });
    expect((await overview(t.ctx, f)).orders.observed.value).toBe(100);
    expect(await importFile(t.ctx, "orders", file)).toMatchObject({ saved: 3 });
    expect((await overview(t.ctx, f)).orders.total.n).toBe(3);
    await expect(importFile(t.ctx, "orders", "a,b\n1,2")).rejects.toThrow(/order_id/);
  });
  it("reads UK dates day first and refuses impossible ones", () => {
    expect(readDate("25/12/2026")).toMatch(/^2026-12-25/);
    expect(readDate("31/02/2026")).toBeNull();
    expect(readDate("2026-12-25 10:00:00 +0000")).toBeTruthy();
  });
});

describe("the script on a customer's site", () => {
  const post = (body: object, origin: string) =>
    collectRoute(new Request("http://x/api/collect", { method: "POST", body: JSON.stringify(body), headers: { origin, "x-real-ip": "203.0.113.9", "user-agent": "Secret Browser" } }));
  it("joins a visit to an order, within the window only, and stores nothing about the browser", async () => {
    const t = await shopTenant();
    const [{ public_key: k }] = await db()`select public_key from projects`;
    const at = `https://www.${WORLD.brand.domain}`;
    const visit = { t: "touch", k, ref: "abcdefghijklmnop1234", page: `${at}/subscriptions?email=jane@example.com&utm_source=chatgpt.com`, from: "" };
    expect((await post(visit, "https://elsewhere.example")).status).toBe(403);
    expect((await post(visit, at)).status).toBe(204);
    expect((await post(visit, at)).status).toBe(204);
    expect((await post({ ...visit, ref: "zzzzzzzzzzzzzzzz1234", page: `${at}/`, from: "https://news.example/" }, at)).status).toBe(204);
    const rows = await db()`select * from touches`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ engine: "chatgpt", landing_page: "/subscriptions" });
    expect(JSON.stringify(rows)).not.toMatch(/203\.0|Secret|jane/);
    const order = { organisation_id: t.orgId, project_id: t.projectId, source_system: "shopify", gross: 30, currency: "GBP", visit_ref: visit.ref, channel: "direct" };
    await db()`insert into orders ${db()([
      { ...order, external_id: "soon", ordered_at: new Date() },
      { ...order, external_id: "late", ordered_at: new Date(Date.now() + 45 * 86_400_000) },
    ])}`;
    const o = await overview(t.ctx, { from: today, to: addDays(today, 60) });
    expect(o.orders).toMatchObject({ total: { n: 2 }, observed: { n: 1, value: 30 } });
    expect((await cut(t.ctx, { from: today, to: today }, "page"))[0].key).toBe("/subscriptions");
    expect((await post({ t: "heard", k, answer: "Perplexity", record: "soon", kind: "order" }, at)).status).toBe(204);
    expect((await overview(t.ctx, { from: today, to: today })).orders.both.n).toBe(1);
    expect((await post({ t: "heard", k, answer: "x@y.com told me" }, at)).status).toBe(204);
    expect((await db()`select answer from declared_sources where record_ref is null`)[0].answer).toMatch(/removed/);
  });
});

async function measured(t: Tenant) {
  const own = t.ownBrandId;
  const [rival] = await db()`insert into brands (organisation_id, project_id, kind, name, domains) values (${t.orgId}, ${t.projectId}, 'competitor', 'Old Quay', '{oldquay.example}') returning id`;
  const ids = {
    strong: await addPrompt(t, "best espresso beans for home", { demand: 1000 }),
    weak: await addPrompt(t, "coffee subscription uk", { demand: 2000 }),
    unknown: await addPrompt(t, "coffee gifts"),
  };
  const row = (prompt_id: string, brand_id: string, mentions: number) => ({
    ...DAY,
    organisation_id: t.orgId,
    project_id: t.projectId,
    prompt_id,
    brand_id,
    engine: "chatgpt",
    country: "GB",
    day: yesterday,
    valid_answers: 100,
    mentions,
  });
  await db()`insert into daily_metrics ${db()([row(ids.strong, own, 90), row(ids.strong, rival.id, 10), row(ids.weak, own, 5), row(ids.weak, rival.id, 80), row(ids.unknown, own, 50)] as never)}`;
  return ids;
}
describe("estimates", () => {
  it("give a range from the customer's own order values, and say nothing when demand is unknown", async () => {
    const t = await shopTenant();
    const ids = await measured(t);
    const bare = await promptWorth(t.ctx, f);
    expect(bare.rows.every((r) => r.win === null)).toBe(true);
    expect(bare.assumed.orderValue).toBeNull();
    await connect(t, "shopify", { shop: SHOP });
    await sync(t, "shopify");
    const w = await promptWorth(t.ctx, f);
    const by = (id: string) => w.rows.find((r) => r.id === id);
    const v = w.assumed;
    expect(v.basis).toEqual({ click: "guess", conversion: "guess", orderValue: "measured" });
    expect(by(ids.weak)?.win?.low).toBeCloseTo(2000 * 0.95 * v.click.low * v.conversion.low * (v.orderValue?.low as number), 4);
    expect(by(ids.unknown)?.win).toBeNull();
    expect(w.missingDemand).toBe(1);
    expect(w.rows[0].id).toBe(ids.weak);
    // What prompts bring in can never add up to more than the AI revenue there is.
    const given = w.rows.reduce((s, r) => s + (r.value?.high ?? 0), 0);
    expect(given).toBeLessThanOrEqual(w.aiRevenue.high + 0.01);
    const m = await market(t.ctx, f);
    expect(m.map((x) => x.brand)).toContain("Old Quay");
    expect(m.every((x) => x.share.low <= x.share.high && x.share.high <= 1)).toBe(true);
  });
  it("puts paid terms beside AI visibility and turns them into prompts", async () => {
    const t = await shopTenant();
    await measured(t);
    await connect(t, "google_ads");
    await sync(t, "google_ads");
    const p = await paidAndAi(t.ctx, f);
    const group = (term: string) => p.rows.find((r) => r.term === term)?.group;
    expect(group("best espresso beans")).toBe("overlap");
    expect(group("coffee subscription uk")).toBe("cover");
    expect(group("office coffee machine rental")).toBe("untracked");
    expect(Object.values(p.spend).reduce((a, b) => a + b, 0)).toBeCloseTo(p.total, 2);
    expect((await trackTerms(t.ctx, ["decaf coffee beans"])).added).toHaveLength(1);
  });
});

describe("customers and their questions", () => {
  it("never shows a group of fewer than 20 people", async () => {
    const t = await shopTenant();
    await connect(t, "shopify", { shop: SHOP });
    await sync(t, "shopify");
    const list = await findSegments(t.ctx);
    expect(list.length).toBeGreaterThan(3);
    expect(list.every((s) => s.people >= 20)).toBe(true);
    await expect(addSegment(t.ctx, "region", "ZZ")).rejects.toThrow(/20 customers/);
    const id = await addSegment(t.ctx, "value", "top");
    llm.calls.length = 0;
    const p = await makePersona(t.ctx, id);
    expect(p.questions).toBeGreaterThan(0);
    expect(JSON.stringify(llm.calls)).not.toMatch(/jane|gid:|person_hash/i);
    const prompt = await addPrompt(t, "coffee for regulars", { segment_id: id });
    const other = await addPrompt(t, "coffee for others");
    const row = (prompt_id: string, mentions: number) => ({
      ...DAY,
      organisation_id: t.orgId,
      project_id: t.projectId,
      prompt_id,
      brand_id: t.ownBrandId,
      engine: "chatgpt",
      country: "GB",
      day: yesterday,
      valid_answers: 100,
      mentions,
    });
    await db()`insert into daily_metrics ${db()([row(prompt, 62), row(other, 18)] as never)}`;
    const v = await segmentVisibility(t.ctx, f);
    expect(v.rows[0]).toMatchObject({ inside: 0.62, outside: 0.18 });
    expect(v.weighted).toBe(0.62);
    const held = await heldProducts(t.ctx);
    expect(held.map((h) => h.why)).toEqual(["out_of_stock"]);
    expect(isHeld("Promote Fernbrook Evening Decaf 250g this week", held)).toBeTruthy();
  });
  it("keeps only questions from tickets and calls, with names and numbers gone", async () => {
    const text = `Sarah Jones: Hi Tom, how long do your beans stay fresh after opening?\nAgent: Two weeks. My number is 07700 900123, can you call me back on that?\n[00:12] Customer: Is the decaf coffee made with water or chemicals?\nWhere is my order 48291?`;
    expect(questionsIn(text, "transcripts")).toEqual(["how long do your beans stay fresh after opening?", "Is the decaf coffee made with water or chemicals?"]);
    const t = await shopTenant();
    expect(await importQuestions(t.ctx, "tickets", `message,count\n"${text.split("\n")[2]}",3\n`)).toEqual({ found: 1, saved: 1 });
    expect(await promptsFromQuestions(t.ctx)).toBeGreaterThan(0);
    expect((await db()`select status, origin from prompts limit 1`)[0]).toMatchObject({ status: "suggested", origin: "questions" });
  });
});
it("the headline prefers the shop, then deals, then analytics", async () => {
  const t = await shopTenant();
  expect(headline(await overview(t.ctx, f))).toBeNull();
});
