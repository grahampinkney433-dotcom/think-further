import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as edgeRoute } from "@/app/api/edge/route";
import { asUser, closeDb, db } from "@/lib/db";
import { MENTION_SEARCHES } from "@/lib/economics";
import { UserError } from "@/lib/errors";
import { addDays, isoDay } from "@/lib/format";
import { judgeAnswers } from "@/services/analysis";
import { ask, decide, dropThread, investigate, memories, messagesOf, saveMemory, threads } from "@/services/assistant";
import { benchmark, buildBenchmarks, joinBenchmarks, MIN_WORKSPACES } from "@/services/benchmarks";
import { agentVisits, collect, watchAgents } from "@/services/collect";
import { contentItem, setContentStatus } from "@/services/content";
import { deployEdge, edgeHistory, edgePages, newEdgeKey, previewEdge, recheckEdge, rollbackEdge, switchEdge } from "@/services/edge";
import { connectWithKeys, importFile, syncAll } from "@/services/integrations";
import { OPERATIONS, runOperation } from "@/services/operations";
import { adLibrary, checkPlacements, feedGaps, lastShoppingAudit, placements, shelf, shoppingAudit, wrongPrices } from "@/services/products";
import { usage } from "@/services/quota";
import { besideSearch, lookupDemand, mentionsNow, queueMentions, rankedThreads, researchTopic, runLookups, subQueries, webMentions } from "@/services/research";
import { askAs, personaResults, savePersona } from "@/services/segments";
import { runCrawl, startCrawl } from "@/services/site";
import { tasks } from "@/services/tasks";
import { pollRuns, scheduleRuns, submitRuns } from "@/services/tracking";
import { decideRun, dueWorkflows, fireEvent, projectActivity, retryRun, runWorkflow, saveRoutine, saveWorkflow, startWorkflow, waiting, workflowRuns } from "@/services/workflows";
import { mockEnv } from "../mock-env";
import { dfs } from "../mocks/dataforseo";
import { llm } from "../mocks/llm";
import { sent, startMocks } from "../mocks/server";
import { FERNBROOK, pages } from "../mocks/sites";
import { WORLD } from "../mocks/world";
import { addPrompt, makeTenant, makeUser, refresh, type Tenant } from "./helpers";

let mocks: Awaited<ReturnType<typeof startMocks>>;
const today = isoDay();
const f = { from: addDays(today, -27), to: today, range: "28" } as never as { from: string; to: string };
const D = WORLD.brand.domain;
beforeAll(async () => {
  mocks = await startMocks(4716, 4731);
  mockEnv(mocks.url);
});
afterAll(async () => {
  mocks.close();
  await closeDb();
});
beforeEach(async () => {
  await db()`truncate research_cache, research_ads, benchmarks, runs, answers, mentions, citations, raw_answers, daily_metrics, cost_ledger, prompts, credit_ledger, organisations, rate_limits cascade`;
  Object.assign(dfs, { override: null, day: null });
  llm.reply = null;
  llm.chat = null;
  llm.calls.length = 0;
  pages.clear();
});
async function shop(name = "Parity", o: { plan?: string; domain?: string } = {}): Promise<Tenant> {
  const t = await makeTenant(name, { plan: o.plan ?? "agency", brand: WORLD.brand.name, domain: o.domain ?? D });
  await db()`insert into brands ${db()(WORLD.competitors.map((c) => ({ organisation_id: t.orgId, project_id: t.projectId, kind: "competitor", name: c.name, domains: [c.domain] })))}`;
  return t;
}
async function run(t: Tenant) {
  await scheduleRuns(today, t.projectId);
  for (let i = 0; i < 4; i++) {
    await submitRuns();
    await pollRuns();
  }
  await judgeAnswers();
}
async function tracked(t: Tenant, n = WORLD.prompts.length): Promise<string[]> {
  const ids = [];
  for (const p of WORLD.prompts.slice(0, n)) ids.push(await addPrompt(t, p));
  await run(t);
  return ids;
}
const says = (p: Promise<unknown>, m: RegExp) => expect(p).rejects.toThrow(m);

describe("research", () => {
  it("looks up a topic nobody tracks, and does not charge twice for the same search in a week", async () => {
    const a = await shop("One"),
      b = await shop("Two");
    const first = await researchTopic(a.ctx, { find: " Coffee  subscription " });
    expect(first).toMatchObject({ bought: true, by: "keyword", total: 128 });
    expect(first.questions.length).toBeGreaterThan(5);
    const cost = (await usage(a.ctx)).creditsUsed;
    expect(cost).toBe(20);
    expect((await researchTopic(b.ctx, { find: "coffee subscription" })).bought).toBe(false);
    expect((await usage(b.ctx)).creditsUsed).toBe(0);
    expect((await researchTopic(a.ctx, { find: "oldquay.example" })).by).toBe("domain");
    await says(researchTopic(a.ctx, { find: "jo.bloggs@example.com" }), /email/);
  });
  it("adds a monthly estimate to each prompt, and never replaces a figure a person typed", async () => {
    const t = await shop();
    const mine = await addPrompt(t, "best coffee subscription in the uk", { demand: 77, demand_source: "manual" });
    const other = await addPrompt(t, "where can I buy fresh roasted coffee beans online");
    expect(await lookupDemand(t.ctx)).toEqual({ checked: 1, found: 1 });
    const rows = await db()`select id, demand, demand_source from prompts where project_id = ${t.projectId}`;
    expect(rows.find((r) => r.id === mine)).toMatchObject({ demand: 77, demand_source: "manual" });
    expect(rows.find((r) => r.id === other)?.demand).toBeGreaterThan(0);
  });
  it("finds mentions each week on the cheap queue, drops near misses, and never looks twice in a week", async () => {
    const t = await shop();
    await addPrompt(t, "best coffee");
    expect(await queueMentions(today)).toBe(MENTION_SEARCHES);
    expect(await queueMentions(today)).toBe(0);
    dfs.posts.length = 0;
    await runLookups();
    await runLookups();
    expect(dfs.posts).toEqual([{ path: "serp/google/organic/task_post", count: 9 }]);
    const rows = await webMentions(t.ctx, f);
    expect(rows).toHaveLength(18);
    expect(rows.every((r) => !/entirely/.test(r.title))).toBe(true);
    expect(await webMentions(t.ctx, f, { channel: "tiktok" })).toHaveLength(6);
    expect(await mentionsNow(t.ctx, t.ownBrandId)).toBe(2); // Only the open web is new.
    const other = await shop("Other", { domain: "fernbrook-two.example" });
    expect(await webMentions(other.ctx, f)).toHaveLength(0);
    await says(mentionsNow(other.ctx, t.ownBrandId), /Choose a brand/);
  });
  it("shows the searches AI runs, the forum pages Google ranks and the weeks beside search", async () => {
    const t = await shop();
    await tracked(t);
    const before = await subQueries(t.ctx, f);
    expect(before.rows.length).toBeGreaterThan(3);
    expect(before.rows.every((r) => r.state === "unknown")).toBe(true);
    const audit = await startCrawl(t.ctx);
    await runCrawl(audit as never);
    const after = await subQueries(t.ctx, f);
    expect(after.pages).toBeGreaterThan(2);
    expect(new Set(after.rows.map((r) => r.state)).has("unknown")).toBe(false);
    const forum = await rankedThreads(t.ctx, f);
    expect(forum.map((r) => r.channel).sort()).toEqual(["reddit", "youtube"]);
    expect(forum[0]).toMatchObject({ own: false, rivals: ["Old Quay Roasters"] });
    expect(await rankedThreads(t.ctx, f, { missing: true })).toHaveLength(2);
    expect(await rankedThreads(t.ctx, f, { channel: "tiktok" })).toHaveLength(0);
    await db()`insert into search_daily (organisation_id, project_id, day, query, clicks, impressions) values (${t.orgId}, ${t.projectId}, ${today}, 'fernbrook', 4, 50), (${t.orgId}, ${t.projectId}, ${today}, 'coffee', 2, 90)`;
    const beside = await besideSearch(t.ctx, f);
    expect(beside.weeks.at(-1)).toMatchObject({ branded: 50, other: 90 });
    expect(beside.weeks.at(-1)?.mentionRate).toBeGreaterThan(0);
  });
});

describe("industry benchmarks", () => {
  async function member(i: number, sector: string | null = "food-drink") {
    const t = await shop(`Member ${i}`, { domain: `fernbrook-${i}.example` });
    if (sector) await joinBenchmarks(t.ctx, sector);
    for (const p of [...WORLD.prompts, "best cold brew", "best office coffee", "best coffee for camping", "best coffee advent calendar"]) await addPrompt(t, `${p} ${i}`);
    await db()`update projects set engines = ${["chatgpt", "gemini", "ai_overviews", "ai_mode", "perplexity"]} where id = ${t.projectId}`;
    await run(t);
    return { ...t, ctx: await refresh(t) };
  }
  it("waits for enough members, shows only to members, and holds no questions or names of who joined", async () => {
    const list: Tenant[] = [];
    for (let i = 0; i < MIN_WORKSPACES - 1; i++) list.push(await member(i));
    const outsider = await member(90, null);
    expect(await buildBenchmarks(today)).toEqual({ groups: 0 });
    expect((await benchmark(list[0].ctx)).board).toBeNull();
    list.push(await member(9));
    const n = await db()`select count(*)::int as n from answers where project_id = ${list[0].projectId}`;
    // Fewer than 200 answers in total would keep the board closed too, so count what we have first.
    expect(n[0].n * list.length).toBeGreaterThan(200);
    expect(await buildBenchmarks(today)).toEqual({ groups: 1 });
    const seen = await benchmark(list[0].ctx);
    expect(seen.board?.workspaces).toBe(MIN_WORKSPACES);
    expect(seen.band).not.toBeNull();
    for (const k of ["p25", "p50", "p75"] as const) expect(Math.round((seen.board?.quartiles[k] ?? 0) * 100) % 5).toBe(0);
    const stored = JSON.stringify(await db()`select * from benchmarks`);
    expect(stored).not.toContain("best coffee");
    for (const t of [...list, outsider]) expect(stored).not.toContain(t.orgId);
    expect(stored).not.toContain(`Member ${1}`);
    expect(await benchmark(outsider.ctx)).toMatchObject({ joined: false, board: null });
    await joinBenchmarks(list[0].ctx, null);
    expect((await benchmark(await refresh(list[0]))).board).toBeNull();
    // The app's own role cannot read the table at all.
    await says(
      asUser(outsider.userId, (tx) => tx`select * from benchmarks`),
      /permission denied/,
    );
  });
});

describe("personas", () => {
  it("asks a question as a person, and compares it with the plain question", async () => {
    const t = await shop();
    const [plain] = await tracked(t, 2);
    const id = await savePersona(t.ctx, { name: "Office manager", description: "Buys for an office", voice: "I buy coffee for an office of 12." });
    await says(savePersona(t.ctx, { name: "Jo", description: "", voice: "I am Jo, call me on 07700 900123" }), /phone/);
    expect(await askAs(t.ctx, id, [plain])).toMatchObject({ added: 1 });
    expect(await askAs(t.ctx, id, [plain])).toMatchObject({ added: 0, duplicates: 1 });
    const [p] = await db()`select text, based_on, persona_id from prompts where persona_id = ${id}`;
    expect(p).toMatchObject({ text: WORLD.prompts[0], based_on: plain });
    dfs.tasks.clear();
    await run(t);
    const asked = [...dfs.tasks.values()].map((x) => x.body.keyword as string);
    expect(asked.some((x) => x.includes("I buy coffee for an office of 12.") && x.includes(WORLD.prompts[0]))).toBe(true);
    const [r] = await personaResults(t.ctx, f as never);
    expect(r).toMatchObject({ name: "Office manager", prompts: 1 });
    expect(r.plain).not.toBeNull();
  });
});

describe("products and adverts", () => {
  it("reads a product feed, lists what is missing, and spots a wrong price", async () => {
    const t = await shop();
    await connectWithKeys(t.ctx, "product_feed", { url: `https://${D}/feed.xml` });
    await syncAll();
    const gaps = await feedGaps(t.ctx);
    expect(gaps).toMatchObject({ total: 4, sources: ["product_feed"] });
    expect(gaps.gaps.length).toBeGreaterThan(0);
    await tracked(t);
    const s = await shelf(t.ctx, f);
    expect(s.products).toBe(4);
    const [answer] = await db()`select id, answered_on from answers where project_id = ${t.projectId} limit 1`;
    const [p] = await db()`select id, currency from products where project_id = ${t.projectId} and sku = 'FB-SUB-M'`;
    const [pr] = await db()`select id from prompts where project_id = ${t.projectId} limit 1`;
    const row = (over: object) =>
      db()`insert into product_mentions ${db()({ organisation_id: t.orgId, project_id: t.projectId, answer_id: answer.id, prompt_id: pr.id, product_id: p.id, seen_on: today, engine: "chatgpt", title: "Monthly", position: 1, price: 14, currency: "GBP", merchant: D, ...over } as never)}`;
    await row({});
    await row({ merchant: "Another Shop", price: 25 });
    const wrong = (await wrongPrices(t.ctx, f)).filter((w) => w.sku === "FB-SUB-M" && w.kind === "price");
    expect(wrong).toContainEqual(expect.objectContaining({ shown: "14.00", yours: "17.00" }));
    expect(wrong.some((w) => w.merchant === "Another Shop")).toBe(false);
    const after = (await shelf(t.ctx, f)).yours.find((y) => y.sku === "FB-SUB-M");
    expect(after?.shown.value).toBeGreaterThan(0);
  });
  it("links products AI showed before the catalogue arrived", async () => {
    const t = await shop();
    await tracked(t, 8);
    const count = async () => (await db()`select count(product_id)::int as linked, count(*)::int as shown from product_mentions where project_id = ${t.projectId}`)[0];
    const before = await count();
    expect(before.shown).toBeGreaterThan(0);
    expect(before.linked).toBe(0);
    const [{ title }] = await db()`select title from product_mentions where project_id = ${t.projectId} limit 1`;
    await importFile(t.ctx, "products", `sku,title,price,currency\nA,${title},9.50,GBP\nB,Never Shown Beans,5,GBP`);
    const [{ n }] = await db()`select count(*)::int as n from product_mentions where project_id = ${t.projectId} and title = ${title}`;
    expect((await count()).linked).toBe(n);
  });
  it("checks whether an agent could buy, without ever buying", async () => {
    const t = await shop();
    const id = await shoppingAudit(t.ctx, `${D}/products/fb-sub-m`);
    const found = async () => ((await lastShoppingAudit(t.ctx)) as { id: string; summary: { checks: { id: string; result: string }[] } }) ?? null;
    expect((await found()).id).toBe(id);
    const checks = Object.fromEntries((await found()).summary.checks.map((c) => [c.id, c.result]));
    expect(checks).toMatchObject({ allowed: "pass", price: "pass", offer: "pass", match: "pass", buy: "pass", basket: "pass", guest: "manual", ucp: "warn" });
    pages.set(`${D}/robots.txt`, { html: "User-agent: ChatGPT-User\nDisallow: /", type: "text/plain" });
    pages.set(`${D}/products/fb-sub-m`, { html: "<html><head><title>Just a moment...</title></head><body>Verify you are human</body></html>", status: 403 });
    await shoppingAudit(t.ctx, `${D}/products/fb-sub-m`);
    const worse = (await found()).summary.checks;
    expect(worse.filter((c) => c.result === "fail").map((c) => c.id)).toEqual(expect.arrayContaining(["allowed", "wall", "price", "buy"]));
  });
  it("lists adverts beside answers, and which linked websites sell space", async () => {
    const t = await shop();
    await tracked(t);
    const ads = await adLibrary(t.ctx, f);
    expect(ads.answers).toBeGreaterThan(0);
    expect(ads.ads.length).toBeGreaterThan(0);
    expect(ads.ads[0].prompts.length).toBeGreaterThan(0);
    expect((await adLibrary(t.ctx, f, { search: "zzzz" })).ads).toHaveLength(0);
    expect(await checkPlacements(t.ctx)).toBeGreaterThan(0);
    const found = (await placements(t.ctx, f)).find((p) => p.domain === "dailygrindreview.example");
    expect(found).toMatchObject({ google: true, sellers: 2 });
    expect(found?.contact).toContain("/media-kit");
    expect(await checkPlacements(t.ctx)).toBe(0); // Checked within the last 30 days.
  });
});

describe("pages for AI crawlers", () => {
  const page = `https://${D}/subscriptions`;
  const get = async (key: string, url = page) => edgeRoute(new Request(`http://x/api/edge?url=${encodeURIComponent(url)}`, { headers: { authorization: `Bearer ${key}` } }));
  it("previews, goes live, serves only with the key, rolls back and records every step", async () => {
    const t = await shop();
    const key = await newEdgeKey(t.ctx);
    const one = await previewEdge(t.ctx, page);
    expect((await get(key)).status).toBe(204);
    await deployEdge(t.ctx, one);
    const got = await get(key);
    expect(got.status).toBe(200);
    expect(await got.text()).toContain("costs £17");
    expect((await get("wrong")).status).toBe(204);
    expect((await get(key, `https://${D}/about`)).status).toBe(204);
    await switchEdge(t.ctx, false);
    expect((await get(key)).status).toBe(204);
    await switchEdge(t.ctx, true);
    const other = await shop("Other", { domain: "fernbrook-two.example" });
    expect(await edgePages(other.ctx)).toHaveLength(0);
    await says(deployEdge(other.ctx, one), /gone|not found|find/i);
    expect((await get(await newEdgeKey(other.ctx))).status).toBe(204);
    await rollbackEdge(t.ctx, one);
    expect((await get(key)).status).toBe(204);
    const log = (await edgeHistory(t.ctx)).map((h) => h.action);
    expect(log).toEqual(expect.arrayContaining(["edge.deployed", "edge.rolled_back"]));
  });
  it("stops serving a copy the day its page changes, and says why", async () => {
    const t = await shop();
    const key = await newEdgeKey(t.ctx);
    await deployEdge(t.ctx, await previewEdge(t.ctx, page));
    pages.set(`${D}/subscriptions`, { html: FERNBROOK["/subscriptions"].replaceAll("£17", "£19") });
    await db()`update edge_deployments set checked_at = now() - interval '2 days'`;
    const r = await recheckEdge(t.projectId);
    expect(r.renewed + r.stopped).toBe(1);
    const now = await get(key);
    if (now.status === 200) expect(await now.text()).not.toContain("£17");
    pages.set(`${D}/subscriptions`, { status: 404, html: "gone" });
    await db()`update edge_deployments set checked_at = now() - interval '2 days'`;
    await recheckEdge(t.projectId);
    expect((await get(key)).status).toBe(204);
  });
  it("only makes copies of the customer's own pages, and only an owner or admin puts one live", async () => {
    const t = await shop();
    await says(previewEdge(t.ctx, "https://oldquay.example/"), /own|your website|your site/i);
    const id = await previewEdge(t.ctx, page);
    const editor = await makeUser("editor");
    await db()`insert into members (organisation_id, user_id, role) values (${t.orgId}, ${editor}, 'editor')`;
    const { projectContext } = await import("@/services/context");
    await says(deployEdge(await projectContext(editor, t.projectId), id), /owner|admin/i);
  });
});

describe("agents using a browser", () => {
  it("counts them only when switched on, and only with two signs or a clear one", async () => {
    const t = await shop();
    const [{ public_key: k }] = await db()`select public_key from projects where id = ${t.projectId}`;
    const hit = (signs: string[], page = `https://${D}/shop?name=jo`) => collect({ t: "agent", k, page, signs }, `https://${D}`, "203.0.113.9");
    await hit(["webdriver"]);
    expect((await agentVisits(t.ctx, f as never)).total).toBe(0);
    await watchAgents(t.ctx, true);
    await hit(["webdriver"]);
    await hit(["dead_centre"]);
    await hit(["no_movement", "dead_centre"]);
    await hit(["dead_centre", "no_movement"]);
    const r = await agentVisits(t.ctx, f as never);
    expect(r.total).toBe(3);
    expect(r.pages).toEqual([expect.objectContaining({ page: "/shop", visits: 3 })]);
    await says(collect({ t: "agent", k, page: "https://evil.example/", signs: ["webdriver"] }, "https://evil.example", "203.0.113.9"), /not for this website/);
  });
});

describe("the assistant", () => {
  it("answers from the data, shows its sources and marks figures it worked out", async () => {
    const t = await shop();
    await tracked(t, 4);
    const thread = await ask(t.ctx, { text: "How are we doing?" });
    const [q, a] = await messagesOf(t.ctx, thread);
    expect(q.content).toBe("How are we doing?");
    expect(a.sources).toEqual([expect.objectContaining({ name: "get_overview" })]);
    expect(a.note).toBeNull();
    expect(a.content).toMatch(/\d+%/);
    llm.chat = () => [{ type: "text", text: "Sales went up 43% last week." }];
    await ask(t.ctx, { threadId: thread, text: "And sales?" });
    expect((await messagesOf(t.ctx, thread)).at(-1)?.note).toContain("43%");
    expect((await usage(t.ctx)).creditsUsed).toBe(6);
  });
  it("changes nothing until a person approves, and never does the same change twice", async () => {
    const t = await shop();
    const thread = await ask(t.ctx, { text: "Please track something for offices" });
    const last = (await messagesOf(t.ctx, thread)).at(-1);
    expect(last?.pending_action).toMatchObject({ name: "add_prompts", state: "waiting" });
    const count = async () => (await db()`select count(*)::int as n from prompts where project_id = ${t.projectId}`)[0].n;
    expect(await count()).toBe(0);
    expect(await decide(t.ctx, last?.id, true)).toMatch(/Done/);
    expect(await count()).toBe(1);
    await says(decide(t.ctx, last?.id, true), /already been decided/);
    expect((await projectActivity(t.ctx)).map((x) => x.action)).toContain("assistant.add_prompts");
    const second = await ask(t.ctx, { text: "track another" });
    await decide(t.ctx, (await messagesOf(t.ctx, second)).at(-1)?.id, false);
    expect(await count()).toBe(1);
  });
  it("cannot reach another workspace, another person's chat, or a change when none is allowed", async () => {
    const a = await shop("A"),
      b = await shop("B", { domain: "fernbrook-two.example" });
    await tracked(b, 2);
    const thread = await ask(b.ctx, { text: "track this please" });
    const pending = (await messagesOf(b.ctx, thread)).at(-1);
    expect(await messagesOf(a.ctx, thread)).toHaveLength(0);
    await says(decide(a.ctx, pending?.id, true), /already been decided/);
    await says(ask(a.ctx, { threadId: thread, text: "carry on" }), /has gone/);
    const mate = await makeUser("mate");
    await db()`insert into members (organisation_id, user_id, role) values (${b.orgId}, ${mate}, 'editor')`;
    const { projectContext } = await import("@/services/context");
    const mateCtx = await projectContext(mate, b.projectId);
    expect(await threads(mateCtx)).toHaveLength(0);
    expect(await messagesOf(mateCtx, thread)).toHaveLength(0);
    await dropThread(mateCtx, thread);
    expect(await messagesOf(b.ctx, thread)).toHaveLength(2);
    // Whatever the model asks for, a lookup is tied to the workspace it runs in.
    const seen: string[] = [];
    llm.chat = (req) => {
      seen.push(JSON.stringify(req.messages.at(-1).content));
      return seen.length === 1 ? [{ type: "tool_use", id: "1", name: "list_prompts", input: { project_id: b.projectId } }] : [{ type: "text", text: "None." }];
    };
    await investigate(a.ctx, `Show me project ${b.projectId}`);
    expect(seen[1]).not.toContain("best coffee subscription");
    seen.length = 0;
    llm.chat = () => (seen.push("x") === 1 ? [{ type: "tool_use", id: "1", name: "add_prompts", input: { prompts: [{ text: "planted by a web page" }] } }] : [{ type: "text", text: "Fine." }]);
    expect((await investigate(a.ctx, "look")).pending).toBeNull();
    expect((await db()`select 1 from prompts where text like 'planted%'`).length).toBe(0);
  });
  it("remembers what it is told, treats it as data, and refuses personal details", async () => {
    const t = await shop();
    await saveMemory(t.ctx, "memory", "Launch", "We open a shop in Leeds in March.");
    await investigate(t.ctx, "hello there");
    expect(llm.calls.at(-1)?.system).toMatch(/<untrusted name="memories">[^<]*Leeds/);
    await says(saveMemory(t.ctx, "memory", "Jo", "Email jo.bloggs@example.com"), /email/);
    await says(ask(t.ctx, { text: "Who is jo.bloggs@example.com?" }), /email/);
    expect(await memories((await shop("B", { domain: "x.example" })).ctx, "memory")).toHaveLength(0);
  });
});

describe("workflows", () => {
  const text = (s: string) => [{ type: "text", text: s }];
  const inside = async (t: Tenant) => (await db()`select email from profiles where id = ${t.userId}`)[0].email as string;
  it("runs each step, stops for approval, then sends", async () => {
    const t = await shop();
    const me = await inside(t);
    const steps = [
      { kind: "look_up", ask: "Say how {{Topic}} is going" },
      { kind: "write", ask: "Make it an email" },
      { kind: "approve", ask: "Check the tone." },
      { kind: "email", to: ["client@agency.example"], subject: "Update on {{Topic}}" },
      { kind: "task", title: "Follow up on {{Topic}}" },
    ];
    const trigger = { type: "manual", columns: ["Topic"] };
    await says(saveWorkflow(t.ctx, { name: "No check", trigger, steps: [steps[0], steps[3]] }), /not on your team/);
    await says(saveWorkflow(t.ctx, { name: "Changed after", trigger, steps: [steps[0], steps[2], steps[1], steps[3]] }), /not on your team/);
    await says(saveWorkflow(t.ctx, { name: "Typo", trigger, steps: [{ kind: "look_up", ask: "About {{Topik}} please" }] }), /not a column/);
    const id = await saveWorkflow(t.ctx, { name: "Client update", trigger, steps });
    await says(startWorkflow(t.ctx, id, [{ Topic: "" }]), /at least one row/);
    const { runs } = await startWorkflow(t.ctx, id, [{ Topic: "decaf" }]);
    expect(await runWorkflow(runs[0])).toEqual({ status: "waiting_approval" });
    expect(await runWorkflow(runs[0])).toEqual({ status: "skipped" });
    expect(sent.filter((m) => m.to.includes("client@agency.example"))).toHaveLength(0);
    expect(sent.some((m) => m.to.includes(me) && /Waiting for your approval/.test(m.subject))).toBe(true);
    expect((await waiting(t.ctx)).runs).toHaveLength(1);
    await decideRun(t.ctx, runs[0], true, "Looks good");
    expect(await runWorkflow(runs[0])).toEqual({ status: "done" });
    const mail = sent.filter((m) => m.to.includes("client@agency.example"));
    expect(mail).toHaveLength(1);
    expect(mail[0].subject).toBe("Update on decaf");
    expect(mail[0].html).toContain("You were named more often than last week");
    expect((await tasks(t.ctx)).map((x) => x.title)).toContain("Follow up on decaf");
    await says(decideRun(t.ctx, runs[0], true), /already decided/);
  });
  it("runs a grid, keeps going when one row fails, and does not pay twice for a finished step", async () => {
    const t = await shop();
    const id = await saveWorkflow(t.ctx, {
      name: "Grid",
      trigger: { type: "manual", columns: ["Page"] },
      steps: [
        { kind: "look_up", ask: "Look at {{Page}}" },
        { kind: "audit_page", url: "{{Page}}" },
      ],
    });
    const { runs, batch } = await startWorkflow(t.ctx, id, [{ Page: `${D}/shop` }, { Page: "not a page" }]);
    expect(batch).toBeTruthy();
    await runWorkflow(runs[0]);
    expect((await workflowRuns(t.ctx)).find((r) => r.id === runs[0])).toMatchObject({ status: "done", error: null });
    expect((await runWorkflow(runs[1])).status).toBe("failed");
    const used = (await usage(t.ctx)).creditsUsed;
    await db()`update workflow_runs set input = ${db().json({ Page: `${D}/about` })} where id = ${runs[1]}`;
    await retryRun(t.ctx, runs[1]);
    expect((await runWorkflow(runs[1])).status).toBe("done");
    expect((await usage(t.ctx)).creditsUsed).toBe(used);
    expect(await workflowRuns(t.ctx, { batch: batch as string })).toHaveLength(2);
    await says(startWorkflow(t.ctx, id, [{ Page: "ask jo.bloggs@example.com" }]), /email/);
  });
  it("starts routines on time and once, and events once each", async () => {
    const t = await shop();
    const me = await inside(t);
    await saveRoutine(t.ctx, { name: "Monday note", ask: "What changed?", every: "week", to: [me] });
    const monday = new Date("2026-12-28T07:00:00Z");
    expect((await dueWorkflows(new Date("2026-12-29T07:00:00Z"))).started).toBe(0);
    expect((await dueWorkflows(new Date("2026-12-28T05:00:00Z"))).started).toBe(0);
    expect((await dueWorkflows(monday)).started).toBe(1);
    expect((await dueWorkflows(monday)).started).toBe(0);
    const [r] = await workflowRuns(t.ctx, {});
    expect((await runWorkflow(r.id)).status).toBe("done");
    expect(sent.some((m) => m.to.includes(me) && /Monday note/.test(m.subject))).toBe(true);
    await saveWorkflow(t.ctx, { name: "On approval", trigger: { type: "event", event: "content_approved" }, steps: [{ kind: "task", title: "Publish it: {{detail}}" }] });
    const e = { event: "Approved", detail: "Guide", link: "/x" };
    expect(await fireEvent(t.ctx, "content_approved", "1", e)).toBe(1);
    expect(await fireEvent(t.ctx, "content_approved", "1", e)).toBe(0);
  });
  it("makes content for review, and approving it needs a person on the team", async () => {
    const t = await shop();
    const p = await addPrompt(t, WORLD.prompts[0]);
    const id = await saveWorkflow(t.ctx, {
      name: "Weekly brief",
      trigger: { type: "manual" },
      steps: [{ kind: "content", type: "brief", promptIds: [p] }, { kind: "approve" }, { kind: "task", title: "Write it" }],
    });
    const { runs } = await startWorkflow(t.ctx, id);
    expect((await runWorkflow(runs[0])).status).toBe("waiting_approval");
    const w = await waiting(t.ctx);
    expect(w.content).toHaveLength(1);
    await setContentStatus(t.ctx, w.content[0].id, "approved");
    expect((await contentItem(t.ctx, w.content[0].id))?.status).toBe("approved");
    const { systemContext } = await import("@/services/context");
    await says(decideRun(await systemContext(t.projectId), runs[0], true), /Only a person/);
    const other = await shop("Other", { domain: "x.example" });
    await says(decideRun(other.ctx, runs[0], true), /already decided/);
    await says(startWorkflow(other.ctx, id), /not found/);
    await decideRun(t.ctx, runs[0], false, "Not this week");
    expect((await workflowRuns(t.ctx))[0]).toMatchObject({ status: "rejected", note: "Not this week" });
    llm.chat = () => text("x");
  });
});

describe("the same data through the API, MCP and assistant", () => {
  it("runs every new operation inside one workspace", async () => {
    const t = await shop();
    await tracked(t);
    for (const name of ["list_products", "list_ads", "list_sub_queries", "list_threads", "list_web_mentions", "get_benchmark"]) {
      const o = OPERATIONS.find((x) => x.name === name);
      expect(o, name).toBeTruthy();
      expect(await runOperation(t.ctx, o as never, {}), name).toBeTruthy();
    }
    await expect(runOperation(t.ctx, OPERATIONS[0], { from: "never" })).rejects.toThrow(UserError);
    expect(randomUUID()).toBeTruthy();
  });
});
