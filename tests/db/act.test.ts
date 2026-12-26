import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as logsRoute } from "@/app/api/logs/route";
import { audit as rules } from "@/lib/config";
import { open } from "@/lib/crypto";
import { closeDb, db } from "@/lib/db";
import { addDays, isoDay } from "@/lib/format";
import { checkClaims, corrections, draftCorrection, moveCorrection, perception, saveAttribute, settle, updateCorrections } from "@/services/accuracy";
import { judgeAnswers } from "@/services/analysis";
import { addLogSource, botReport, resolver, uploadLogs } from "@/services/bots";
import { saveFact, saveVoice } from "@/services/brandkit";
import { contentItem, createContent, draftFromBrief, restoreVersion, rewriteSection, saveContent, setContentStatus, versions } from "@/services/content";
import { projectContext } from "@/services/context";
import { chooseAccount, connectWithKeys, finishOAuth, listIntegrations, type Pending, startOAuth } from "@/services/integrations";
import { changes, liftOf, measureChange, predict, recordChange } from "@/services/lift";
import { draftPitch, fillOutreach, moveOutreach, outreach } from "@/services/outreach";
import { places, publishDraft } from "@/services/publish";
import { usage } from "@/services/quota";
import { recommendations, refreshRecommendations, setRecommendation } from "@/services/recommend";
import { accessCheck, auditPage, auditWithPages, crawlSize, issueGroups, latestAudit, runCrawl, setIssue, startCrawl, verifyFix } from "@/services/site";
import { addTask, moveTask, sendToTrello, tasks } from "@/services/tasks";
import { pollRuns, scheduleRuns, submitRuns } from "@/services/tracking";
import { mockEnv } from "../mock-env";
import { dfs } from "../mocks/dataforseo";
import { calls } from "../mocks/integrations";
import { llm } from "../mocks/llm";
import { startMocks } from "../mocks/server";
import { pages } from "../mocks/sites";
import { WORLD } from "../mocks/world";
import { addPrompt, makeTenant, makeUser, type Tenant } from "./helpers";

let mocks: Awaited<ReturnType<typeof startMocks>>;
const today = isoDay();
const f = { from: addDays(today, -27), to: today };
const D = WORLD.brand.domain;
beforeAll(async () => {
  mocks = await startMocks(4701, 4761);
  mockEnv(mocks.url);
});
afterAll(async () => {
  mocks.close();
  await closeDb();
});
beforeEach(async () => {
  await db()`truncate research_cache, runs, answers, mentions, citations, raw_answers, daily_metrics, cost_ledger, prompts, credit_ledger, organisations, bot_hits, referral_daily, rate_limits cascade`;
  Object.assign(dfs, { override: null, day: null });
  llm.reply = null;
  llm.calls.length = 0;
  calls.length = 0;
  pages.clear();
});
async function shop(name = "Act", plan = "agency"): Promise<Tenant> {
  const t = await makeTenant(name, { plan, brand: WORLD.brand.name, domain: D });
  await db()`insert into brands ${db()(WORLD.competitors.map((c) => ({ organisation_id: t.orgId, project_id: t.projectId, kind: "competitor", name: c.name, domains: [c.domain] })))}`;
  return t;
}
async function tracked(t: Tenant): Promise<string[]> {
  const ids = [];
  for (const p of WORLD.prompts) ids.push(await addPrompt(t, p));
  await scheduleRuns(today, t.projectId);
  for (let i = 0; i < 4; i++) {
    await submitRuns();
    await pollRuns();
  }
  await judgeAnswers();
  return ids;
}
const connect = async (t: Tenant, provider: string) => {
  const { url, sealed } = startOAuth(t.ctx, provider, {});
  const back = await fetch(url, { redirect: "manual" });
  return finishOAuth(t.ctx, JSON.parse(open(sealed)) as Pending, Object.fromEntries(new URL(back.headers.get("location") as string).searchParams));
};

describe("website checks", () => {
  it("takes an issue from finding it, to fixing it, to a checked result", async () => {
    const t = await shop();
    const id = await startCrawl(t.ctx, 20);
    const r = await runCrawl(id);
    expect(r.pages).toBeGreaterThanOrEqual(8);
    const before = (await issueGroups(t.ctx)).find((g) => g.check_id === "no_js");
    const issue = before?.items.find((i) => i.url === `https://${D}/thin`);
    expect(before?.severity).toBe("high");
    if (!issue) throw new Error("no issue");
    await refreshRecommendations(t.ctx);
    const rec = (await recommendations(t.ctx)).find((x) => x.key === "site:no_js");
    expect(rec?.title).toMatch(/readable without JavaScript/);
    const task = await addTask(t.ctx, { title: "Fix the news page", issueId: issue.id });
    // Not fixed yet, so the task cannot be closed and the issue stays open.
    await expect(moveTask(t.ctx, task, "done", "https://example.com/pr/1")).rejects.toThrow(/not fixed yet/);
    pages.set(`${D}/thin`, {
      html: `<html lang="en-GB"><head><title>News from the roastery | Fernbrook</title></head><body><h1>News</h1><p>${"Fresh coffee news every week. ".repeat(60)}</p></body></html>`,
    });
    const done = await moveTask(t.ctx, task, "done", "Asked our developer to render it on the server");
    expect(done.note).toMatch(/it is fixed/);
    const [saved] = await db()`select status, fixed_at from audit_issues where id = ${issue.id}`;
    expect(saved.status).toBe("fixed");
    expect(saved.fixed_at).not.toBeNull();
    expect((await tasks(t.ctx))[0].proof).toMatch(/Asked our developer[\s\S]*fixed/);
    // It breaks again: the next crawl opens it again.
    pages.delete(`${D}/thin`);
    await runCrawl(await startCrawl(t.ctx, 20));
    expect((await db()`select status from audit_issues where id = ${issue.id}`)[0].status).toBe("open");
  });

  it("obeys robots.txt, stays on the site, stops at the limit and gives unused checks back", async () => {
    const t = await shop("Crawl", "starter");
    expect(crawlSize(t.ctx)).toBe(20);
    pages.set(`${D}/`, {
      html: `<h1>Home</h1><p>Hi</p><a href="/private/a">p</a><a href="https://oldquay.example/">x</a><a href="/file.pdf">f</a><a href="/about?utm_source=x">a</a><a href="/about/">b</a><a href="/cart">c</a>`,
    });
    pages.set(`${D}/sitemap.xml`, { status: 404 });
    await runCrawl(await startCrawl(t.ctx));
    const urls = (await db()`select url from audit_pages order by url`).map((r) => r.url);
    expect(urls).toEqual(
      [
        `https://${D}/`,
        `https://${D}/about`,
        `https://${D}/shop`,
        `https://${D}/subscriptions`,
        `https://${D}/thin`,
        ...WORLD.products.map((p) => `https://${D}/products/${p.sku.toLowerCase()}`),
      ].sort(),
    );
    expect((await usage(t.ctx)).auditsUsed).toBe(urls.length);
    await runCrawl(await startCrawl(t.ctx, 3));
    expect((await usage(t.ctx)).auditsUsed).toBe(urls.length + 3);
    await db()`update usage_counters set used = 100`;
    await expect(startCrawl(t.ctx)).rejects.toThrow(/used all 100/);
    await expect(auditPage(t.ctx, `https://${D}/shop`)).rejects.toThrow(/not enough left/);
  });

  it("keeps ignored issues ignored, and checks one page on request", async () => {
    const t = await shop();
    const a = await auditPage(t.ctx, `${D}/subscriptions`);
    const got = await auditWithPages(t.ctx, a);
    expect(got?.pages[0].score).toBeGreaterThan(80);
    await auditPage(t.ctx, `https://${D}/thin`);
    const [g] = await issueGroups(t.ctx);
    await setIssue(t.ctx, [g.items[0].id], "ignored");
    await auditPage(t.ctx, `https://${D}/thin`);
    expect((await issueGroups(t.ctx, "ignored"))[0].items[0].id).toBe(g.items[0].id);
    // Someone else's page can be read, but never becomes an issue on our list.
    await auditPage(t.ctx, "https://oldquay.example/");
    expect((await db()`select count(*)::int as n from audit_issues where url like '%oldquay%'`)[0].n).toBe(0);
    await expect(auditPage(t.ctx, "http://169.254.169.254/latest")).rejects.toThrow();
  });

  it("finds crawlers that robots.txt or a firewall turns away", async () => {
    const t = await shop();
    pages.set(`${D}/robots.txt`, { html: "User-agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /", type: "text/plain" });
    const home = "<h1>Home</h1><p>Coffee</p>";
    pages.set(`${D}/`, (ua) => (/PerplexityBot/.test(ua) ? { status: 403, html: "no" } : /bingbot/i.test(ua) ? { html: "<title>Just a moment...</title>" } : { html: home }));
    await accessCheck(t.ctx);
    const rows = (await latestAudit(t.ctx, "access"))?.summary.rows as { bot: string; result: string }[];
    expect(rows.length).toBeGreaterThanOrEqual(40);
    const of = (b: string) => rows.find((r) => r.bot === b)?.result;
    expect([of("OAI-SearchBot"), of("PerplexityBot"), of("bingbot"), of("Googlebot")]).toEqual(["robots", "blocked", "challenged", "open"]);
    const bad = (await issueGroups(t.ctx)).find((g) => g.check_id === "bot:PerplexityBot");
    expect(bad?.severity).toBe("high");
    pages.set(`${D}/`, { html: home });
    expect(await verifyFix(t.ctx, bad?.items[0].id as string)).toMatchObject({ fixed: true });
  });

  it("does not let one tenant touch another's issues", async () => {
    const [a, b] = [await shop("A"), await makeTenant("B")];
    await auditPage(a.ctx, `https://${D}/thin`);
    const [g] = await issueGroups(a.ctx);
    expect(await issueGroups(b.ctx)).toEqual([]);
    await setIssue(b.ctx, [g.items[0].id], "ignored");
    expect((await issueGroups(a.ctx, "ignored")).length).toBe(0);
    await expect(verifyFix(b.ctx, g.items[0].id)).rejects.toThrow(/not found/);
    await expect(addTask(b.ctx, { title: "x", ownerId: a.userId })).rejects.toThrow(/your team/);
  });
});

describe("crawler logs", () => {
  const line = (ua: string, ip: string, path = "/shop", status = 200, ref = "-") =>
    `${ip} - - [${new Date()
      .toUTCString()
      .slice(5, 25)
      .replace(/ /g, "/")
      .replace(/\/(\d\d:)/, ":$1")} +0000] "GET ${path} HTTP/1.1" ${status} 10 "${ref}" "${ua}"`;
  const GPT = "Mozilla/5.0 (compatible; GPTBot/1.3)";
  it("counts real crawlers, marks copies, and never keeps an address", async () => {
    const t = await shop();
    const key = await addLogSource(t.ctx, "cloudflare");
    const body = [
      line(GPT, "192.0.2.9"),
      line(GPT, "192.0.2.9"),
      line(GPT, "203.0.113.5"),
      line("Mozilla/5.0 Chrome/140", "203.0.113.77"),
      line("Mozilla/5.0 Chrome/140", "203.0.113.78", "/subscriptions", 200, "https://chatgpt.com/"),
    ].join("\n");
    const post = (k = key, b: BodyInit = body) => logsRoute(new Request("http://x/api/logs", { method: "POST", headers: { authorization: `Bearer ${k}` }, body: b }));
    expect(await (await post()).json()).toEqual({ ok: true, bots: 3, visits: 1 });
    // The same batch again changes nothing.
    expect(await (await post()).json()).toEqual({ ok: true, bots: 0, visits: 0 });
    const r = await botReport(t.ctx, f);
    expect(r.bots[0]).toMatchObject({ bot: "GPTBot", verified: 2, spoofed: 1 });
    expect(r.visits).toEqual([{ engine: "chatgpt", page: "/subscriptions", n: 1 }]);
    expect(JSON.stringify(await db()`select * from bot_hits`)).not.toMatch(/192\.0\.2|203\.0/);
    expect((await post("log_nope")).status).toBe(403);
    expect((await post("nope")).status).toBe(401);
  });
  it("checks a name both ways when there is no published list", async () => {
    const t = await shop();
    const real = { ...resolver };
    resolver.reverse = async (ip) => (ip === "198.51.100.1" ? ["crawl-1.applebot.apple.com"] : ip === "198.51.100.2" ? ["crawl-2.applebot.apple.com"] : ["evil.example"]);
    resolver.lookup = async (h) => (h === "crawl-1.applebot.apple.com" ? ["198.51.100.1"] : ["198.51.100.99"]);
    const ua = "Mozilla/5.0 (compatible; Applebot/0.1)";
    // The published list in the mock does not include these addresses, so the name check decides.
    await uploadLogs(t.ctx, [line(ua, "198.51.100.1"), line(ua, "198.51.100.2"), line(ua, "198.51.100.3")].join("\n"));
    expect((await botReport(t.ctx, f)).bots[0]).toMatchObject({ bot: "Applebot", verified: 1, spoofed: 2 });
    Object.assign(resolver, real);
    await expect(uploadLogs(t.ctx, "not a log")).rejects.toThrow(/could not read/);
  });
  it("accepts the batch the WordPress plugin sends", async () => {
    const t = await shop();
    const key = await addLogSource(t.ctx, "wordpress");
    const body = JSON.stringify([{ time: Math.floor(Date.now() / 1000), user_agent: GPT, ip: "192.0.2.1", path: "/about", status: 200 }]);
    const r = await logsRoute(new Request("http://x/api/logs", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body }));
    expect(await r.json()).toMatchObject({ bots: 1 });
  });
});

describe("wrong claims", () => {
  it("compares figures by rule", () => {
    expect(settle("match", "costs £19", "£17 a month")).toBe("wrong");
    expect(settle("wrong", "costs £17", "£17.00")).toBe("match");
    expect(settle("unverifiable", "costs £19", "£17")).toBe("unverifiable");
  });
  it("goes from a wrong price, to its source, to fixed once answers change", async () => {
    const t = await shop();
    const day = (n: number) => addDays(today, n);
    await tracked(t);
    await db()`update claims set claim = 'costs £21', seen_on = ${day(-5)}`;
    await saveFact(t.ctx, { category: "price", subject: "Monthly subscription", value: "£17 a month" });
    const source = "https://www.dailygrindreview.example/best-coffee-subscriptions";
    pages.set("www.dailygrindreview.example/best-coffee-subscriptions", { html: "<h1>Best</h1><p>The Fernbrook monthly subscription costs £21 a month. We liked it.</p>" });
    pages.set("dailygrindreview.example/best-coffee-subscriptions", { html: "<h1>Best</h1><p>The Fernbrook monthly subscription costs £21 a month. We liked it.</p>" });
    await db()`insert into citations (organisation_id, project_id, answer_id, answered_on, prompt_id, engine, position, url, host, domain, source_type) select organisation_id, project_id, answer_id, ${today}, prompt_id, engine, 1, ${source}, 'www.dailygrindreview.example', 'dailygrindreview.example', 'editorial' from claims`;
    const r = await checkClaims(t.projectId);
    expect(r.wrong).toBe(1);
    const [c] = await corrections(t.ctx);
    expect(c).toMatchObject({ wrong_claim: "costs £21", correct_value: "£17 a month", severity: "high", status: "open", source_url: source, source_confirmed: true });
    expect(c.source_quote).toMatch(/£21 a month/);
    expect(c.examples.length).toBeGreaterThan(0);
    expect(await draftCorrection(t.ctx, c.id)).toMatch(/£17/);
    await moveCorrection(t.ctx, c.id, "sent");
    // Enough newer answers without the mistake.
    await updateCorrections(t.ctx);
    expect((await corrections(t.ctx))[0].status).toBe("sent");
    await db()`update claims set seen_on = ${day(-20)}`;
    const [p] = await db()`select prompt_id, raw_answer_id from answers where project_id = ${t.projectId} limit 1`;
    for (let i = 0; i < 40; i++)
      await db()`insert into answers (answered_on, organisation_id, project_id, prompt_id, raw_answer_id, engine, country, own_mentioned, judged_at) values (${day(-(i % 10))}, ${t.orgId}, ${t.projectId}, ${c.prompt_ids[0] ?? p.prompt_id}, gen_random_uuid(), 'chatgpt', 'GB', true, now())`;
    expect((await updateCorrections(t.ctx)).resolved).toBe(1);
    expect((await corrections(t.ctx))[0]).toMatchObject({ status: "resolved", resolved_on: today });
    // The mistake comes back.
    await db()`update claims set seen_on = ${today}`;
    await updateCorrections(t.ctx);
    expect((await corrections(t.ctx))[0].status).toBe("open");
    // Changing the fact makes the claim right, so there is nothing left to correct.
    const [fact] = await db()`select id from brand_facts`;
    await saveFact(t.ctx, { category: "price", subject: "Monthly subscription", value: "£21 a month" }, fact.id);
    await db()`update corrections set draft = null`;
    await checkClaims(t.projectId);
    expect(await corrections(t.ctx)).toEqual([]);
  });
  it("groups what AI says about the brand, with your own words", async () => {
    const t = await shop();
    await tracked(t);
    const p = await perception(t.ctx, f);
    expect(p.judged).toBeGreaterThan(0);
    expect(p.attributes.length + p.objections.length).toBeGreaterThan(0);
    for (const x of [...p.attributes, ...p.objections]) expect(x.quote).toMatch(/Fernbrook/);
    await saveAttribute(t.ctx, "Fresh", ["fresh beans"]);
    if (p.attributes.some((a) => a.label === "fresh beans")) expect((await perception(t.ctx, f)).attributes.find((a) => a.label === "fresh")).toMatchObject({ custom: true });
  });
});

describe("what to do next", () => {
  it("ranks work across every area, keeps decisions, and never pushes a product that is out of stock", async () => {
    const t = await shop();
    await tracked(t);
    await db()`insert into products (organisation_id, project_id, sku, title, price, stock, availability) values (${t.orgId}, ${t.projectId}, 'x', 'best decaf coffee beans uk', 10, 0, 'out of stock')`;
    await runCrawl(await startCrawl(t.ctx, 20));
    await accessCheck(t.ctx);
    await refreshRecommendations(t.ctx);
    const list = await recommendations(t.ctx);
    expect(new Set(list.map((r) => r.area)).size).toBeGreaterThanOrEqual(3);
    for (const r of list) {
      expect(r.evidence.items.length).toBeGreaterThan(0);
      expect(`${r.title} ${JSON.stringify(r.evidence)}`).not.toContain("best decaf coffee beans uk");
    }
    expect([...list].sort((a, b) => b.priority - a.priority).map((r) => Number(r.priority))).toEqual(list.map((r) => Number(r.priority)));
    await setRecommendation(t.ctx, list[0].id, "dismissed");
    await addTask(t.ctx, { title: list[1].title, recommendationId: list[1].id });
    await refreshRecommendations(t.ctx);
    const again = await recommendations(t.ctx);
    expect(again.map((r) => r.id)).not.toContain(list[0].id);
    expect((await recommendations(t.ctx, "planned"))[0].id).toBe(list[1].id);
    // Asking twice gives the same task, not two.
    expect(await addTask(t.ctx, { title: "again", recommendationId: list[1].id })).toBe((await tasks(t.ctx))[0].id);
  });
  it("needs proof to finish a task, and copies tasks to Trello once", async () => {
    const t = await shop();
    const id = await addTask(t.ctx, { title: "Call the magazine", ownerId: t.userId, dueOn: addDays(today, 3) });
    await expect(moveTask(t.ctx, id, "done", " ")).rejects.toThrow(/shows it is done/);
    await expect(connectWithKeys(t.ctx, "trello", { key: "k".repeat(32), token: "bad-token-bad-token" })).rejects.toThrow(/did not accept/);
    expect(await connectWithKeys(t.ctx, "trello", { key: "k".repeat(32), token: "t".repeat(64) })).toEqual({ pick: true });
    await expect(sendToTrello(t.ctx, [])).rejects.toThrow(/Choose a Trello list/);
    await chooseAccount(t.ctx, "trello", "l1");
    expect(await sendToTrello(t.ctx, [])).toBe(1);
    await expect(sendToTrello(t.ctx, [])).rejects.toThrow(/no new tasks/);
    const card = calls.find((c) => c.path === "/1/cards");
    expect(JSON.parse(card?.body as string)).toMatchObject({ idList: "l1", name: "Call the magazine", due: `${addDays(today, 3)}T09:00:00.000Z` });
    expect(card?.path).not.toMatch(/token/);
    await moveTask(t.ctx, id, "done", "https://example.com/article");
    expect((await tasks(t.ctx))[0]).toMatchObject({ status: "done", proof: "https://example.com/article" });
  });
  it("builds an outreach list and writes a pitch without looking for a person", async () => {
    const t = await shop();
    await tracked(t);
    expect(await fillOutreach(t.ctx, f)).toBeGreaterThan(0);
    expect(await fillOutreach(t.ctx, f)).toBe(0);
    const [o] = await outreach(t.ctx);
    expect(o.reason).toMatch(/not you/);
    expect(WORLD.competitors.map((c) => c.domain)).not.toContain(o.domain);
    await draftPitch(t.ctx, o.id);
    await moveOutreach(t.ctx, o.id, { status: "contacted" });
    const [after] = (await outreach(t.ctx)).filter((x) => x.id === o.id);
    expect(after).toMatchObject({ status: "contacted" });
    expect(after.pitch).toMatch(/^Subject: /);
    expect((await usage(t.ctx)).creditsUsed).toBe(2);
    await expect(draftPitch(t.ctx, o.id, "Ask jane@example.com")).rejects.toThrow(/take out/);
  });
});

describe("content", () => {
  it("goes from research to a brief, a draft, checks, approval and a draft on the site", async () => {
    const t = await shop();
    const ids = await tracked(t);
    await saveFact(t.ctx, { category: "price", subject: "Monthly subscription", value: "£17 a month for 500g" });
    await saveVoice(t.ctx, { tone: "Warm and plain", approvedClaims: ["Postage is free in the UK"], bannedPhrases: ["world-class"] });
    const brief = await createContent(t.ctx, { kind: "brief", promptIds: [ids[0], ids[8]] });
    const b = await contentItem(t.ctx, brief);
    expect(b.brief.research.answers).toBeGreaterThan(5);
    expect(b.brief.research.terms.map((x: { term: string }) => x.term).join(" ")).not.toMatch(/fernbrook/i);
    const sent = llm.calls.find((c) => c.task === "content_brief");
    expect(sent?.input).toContain("Monthly subscription: £17 a month for 500g");
    expect(sent?.system).toContain("world-class");
    const id = await draftFromBrief(t.ctx, brief);
    let c = await contentItem(t.ctx, id);
    expect(c.body).toMatch(/^# How to choose/);
    expect(c.score).toBeGreaterThan(40);
    expect(c.brand_issues).toContainEqual({ kind: "missing", text: "days after roasting" });
    await expect(setContentStatus(t.ctx, id, "approved")).rejects.toThrow(/before you approve/);
    await saveContent(t.ctx, id, { title: c.title, body: `${c.body.replace("[ADD: days after roasting]", "within 2 days")}\n\nA world-class roast. 97% of customers agree.` });
    c = await contentItem(t.ctx, id);
    expect(c.brand_issues).toEqual([
      { kind: "banned", text: "world-class" },
      { kind: "figure", text: "100g" },
      { kind: "figure", text: "97%" },
    ]);
    await saveContent(t.ctx, id, { title: c.title, body: c.body.replace(/\n\nA world-class.*/, "") });
    await rewriteSection(t.ctx, id, "Can I pause?", "Mention the price");
    c = await contentItem(t.ctx, id);
    expect(c.body).toMatch(/## Can I pause\?\n\nA Fernbrook monthly subscription/);
    expect(c.body).toContain("## Which roaster has the freshest beans?");
    const v = await versions(t.ctx, id);
    expect(v.length).toBe(3);
    await restoreVersion(t.ctx, id, String(v[0].id));
    expect((await contentItem(t.ctx, id)).body).toContain("You can pause, skip or cancel");

    await connectWithKeys(t.ctx, "wordpress", { site: `https://${D}/wp-admin/`, user: "editor", password: "abcd abcd abcd" });
    expect(await places(t.ctx)).toEqual([{ id: "wordpress", name: "WordPress", account: D, ready: true }]);
    await expect(publishDraft(t.ctx, id, "wordpress")).rejects.toThrow(/Approve this first/);
    await setContentStatus(t.ctx, id, "approved");
    expect((await publishDraft(t.ctx, id, "wordpress")).url).toBe(`https://${D}/wp-admin/post.php?post=77&action=edit`);
    const post = JSON.parse(calls.find((x) => x.path.endsWith("/wp/v2/posts"))?.body as string);
    expect(post).toMatchObject({ status: "draft", title: "How to choose a coffee subscription in the UK", slug: "how-to-choose-a-coffee-subscription-in-the-uk" });
    expect(post.content).toContain('<th scope="col">Plan</th>');
    expect(post.content).not.toContain("<h1>");
    expect((await contentItem(t.ctx, id)).status).toBe("published");
    // An edit after approval goes back to draft.
    await saveContent(t.ctx, id, { title: "x", body: "Changed" });
    expect((await contentItem(t.ctx, id)).status).toBe("draft");
  });
  it("sends hidden drafts to Shopify, Webflow and Google Docs", async () => {
    const t = await shop();
    const [id] =
      await db()`insert into content_items (organisation_id, project_id, kind, title, body, status, brief) values (${t.orgId}, ${t.projectId}, 'article', 'Hello', ${"# Hello\n\nFirst paragraph here.\n\n<script>alert(1)</script>"}, 'approved', '{}') returning id`;
    await connectWithKeys(t.ctx, "shopify_blog", { shop: "fernbrook-shop.example", client_id: "a", client_secret: "b" });
    await publishDraft(t.ctx, id.id, "shopify_blog");
    expect(JSON.parse(calls.find((c) => /articleCreate/.test(c.body))?.body as string).variables.article).toMatchObject({ isPublished: false, title: "Hello", body: "<p>First paragraph here.</p>" });
    expect(await connect(t, "webflow")).toEqual({ pick: true });
    await chooseAccount(t.ctx, "webflow", "team");
    await expect(publishDraft(t.ctx, id.id, "webflow")).rejects.toThrow(/no rich text field/);
    await chooseAccount(t.ctx, "webflow", "blog");
    await publishDraft(t.ctx, id.id, "webflow");
    expect(JSON.parse(calls.find((c) => c.path === "/v2/collections/blog/items")?.body as string)).toMatchObject({ isDraft: true, fieldData: { name: "Hello", body: "<p>First paragraph here.</p>" } });
    await connect(t, "google_docs");
    expect((await publishDraft(t.ctx, id.id, "google_docs")).url).toMatch(/docs\.google\.com/);
    const doc = calls.find((c) => c.path.startsWith("/upload/drive"));
    expect(doc?.body).toContain("application/vnd.google-apps.document");
    expect(doc?.body).not.toContain("<script>");
    expect(JSON.stringify(await listIntegrations(t.ctx))).not.toMatch(/at-|secret/);
  });
  it("gives credits back when writing fails, and respects the plan", async () => {
    const t = await shop();
    const p = await addPrompt(t, "best coffee");
    llm.reply = (task) => (task === "content_article" ? "refusal" : undefined);
    await expect(createContent(t.ctx, { kind: "article", promptIds: [p] })).rejects.toThrow(/could not do this/);
    expect((await usage(t.ctx)).creditsUsed).toBe(0);
    await expect(createContent(t.ctx, { kind: "article", promptIds: [p], instructions: "Call 07700 900123" })).rejects.toThrow(/take out/);
    await expect(createContent(t.ctx, { kind: "summary", promptIds: [p] })).rejects.toThrow(/address of the page/);
  });
});

describe("did it work?", () => {
  const cell = (id: string, bk: number, ak: number, n = 70) => ({ id, bk, bn: n, ak, an: n });
  it("takes away what happened to everyone", () => {
    const up = liftOf([cell("a", 14, 42), cell("b", 10, 38), cell("c", 12, 41)], [cell("x", 14, 15), cell("y", 13, 12), cell("z", 12, 13)]);
    expect(up?.verdict).toBe("up");
    expect(up?.lift.value).toBeCloseTo((121 - 36) / 210 - (40 - 39) / 210, 5);
    // Everything rose by the same amount, so the change gets no credit.
    const same = liftOf([cell("a", 14, 42), cell("b", 10, 38), cell("c", 12, 40)], [cell("x", 14, 42), cell("y", 13, 40), cell("z", 12, 39)]);
    expect(same?.verdict).toBe("unclear");
    expect(liftOf([cell("a", 1, 2)], [])).toBeNull();
  });
  it("picks matched prompts nobody worked on, measures, and predicts", async () => {
    const t = await shop();
    const DAY = { no_answer: 0, failed_runs: 0, answers_with_citations: 0, citations: 0, position_sum: 0, position_weight: 0, sentiment_sum: 0, sentiment_n: 0, recommended: 0, judged: 0 };
    const changed = addDays(today, -15);
    const add = async (text: string, before: number, after: number, extra = {}) => {
      const id = await addPrompt(t, text, extra);
      const rows = Array.from({ length: 31 }, (_, i) => {
        const day = addDays(today, -i);
        return {
          ...DAY,
          organisation_id: t.orgId,
          project_id: t.projectId,
          day,
          prompt_id: id,
          engine: "chatgpt",
          country: "GB",
          brand_id: t.ownBrandId,
          valid_answers: 5,
          mentions: day > changed ? after : before,
        };
      });
      await db()`insert into daily_metrics ${db()(rows as never)}`;
      return id;
    };
    const worked = [await add("best coffee t1", 1, 4), await add("best coffee t2", 1, 4), await add("best coffee t3", 1, 3)];
    const calm = [await add("best coffee c1", 1, 1), await add("best coffee c2", 1, 1), await add("best coffee c3", 1, 2), await add("best coffee c4", 1, 1)];
    await add("best coffee branded", 5, 5, { branded: true });
    const id = await recordChange(t.ctx, { title: "New subscriptions page", madeOn: changed, promptIds: worked, days: 14 });
    const [c] = await changes(t.ctx);
    expect(c.control_prompt_ids.sort()).toEqual(calm.sort());
    expect(c.result).toMatchObject({ verdict: "up", prompts: 3, controls: 4 });
    expect(c.measured_at).not.toBeNull();
    expect((await db()`select text from annotations`)[0].text).toBe("New subscriptions page");
    await measureChange(id);
    await expect(recordChange(t.ctx, { title: "x", madeOn: addDays(today, 1), promptIds: worked })).rejects.toThrow(/future/);
    expect(await predict(t.ctx, [calm[0]])).toMatchObject({ basis: "none" });
    for (const v of [0.1, 0.2, 0.3])
      await db()`insert into changes (organisation_id, project_id, made_on, title, prompt_ids, days, result, measured_at) values (${t.orgId}, ${t.projectId}, ${addDays(today, -60)}, 'old', '{}', 14, ${db().json({ lift: { value: v } })}, now())`;
    const p = await predict(t.ctx, [calm[0]]);
    expect(p).toMatchObject({ basis: "past_changes", from: 4 });
  });
});

describe("roles", () => {
  it("lets a viewer look and not change", async () => {
    const t = await shop();
    const viewer = await makeUser("viewer");
    await db()`insert into members (organisation_id, user_id, role) values (${t.orgId}, ${viewer}, 'viewer')`;
    const v = await projectContext(viewer, t.projectId);
    await auditPage(t.ctx, `https://${D}/thin`);
    expect((await issueGroups(v)).length).toBeGreaterThan(0);
    for (const attempt of [
      () => startCrawl(v),
      () => auditPage(v, D),
      () => addTask(v, { title: "x" }),
      () => saveFact(v, { category: "price", subject: "a", value: "b" }),
      () => createContent(v, { kind: "article", promptIds: [t.projectId] }),
      () => addLogSource(v, "webhook"),
    ])
      await expect(attempt()).rejects.toThrow();
    expect(rules.lift.minControls).toBe(3);
  });
});
