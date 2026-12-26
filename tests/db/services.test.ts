import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as snapshotStatus } from "@/app/api/v1/snapshots/[token]/route";
import { POST as snapshotApi } from "@/app/api/v1/snapshots/route";
import { runJob } from "@/jobs";
import { closeDb, db, withSession } from "@/lib/db";
import { getAnswer, listAnswers } from "@/services/answers";
import { allBrands, decideBrand, findNewCompetitors, removeBrand, saveBrand } from "@/services/brands";
import { needsSso, orgContext, projectContext } from "@/services/context";
import { discover, finishSetup } from "@/services/discovery";
import { applyRetention, noteCostCaps, purgeCancelled, sendPlatformAlerts } from "@/services/housekeeping";
import { breakdown, facets, lastDays, promptTable, series, summary } from "@/services/measure";
import { auditLog, updateOrganisation, updateSso } from "@/services/organisations";
import { addPrompts, editPrompts, readImport, suggestions, suggestPrompts } from "@/services/prompts";
import { claimSnapshot, publicSnapshot, runSnapshot, snapshotByToken, startSnapshot } from "@/services/snapshots";
import { citationGap, mentionGap, sourceTable, sourceTypes } from "@/services/sources";
import { pollRuns, scheduleRuns, submitRuns } from "@/services/tracking";
import { mockEnv } from "../mock-env";
import { dfs } from "../mocks/dataforseo";
import { llm } from "../mocks/llm";
import { startMocks } from "../mocks/server";
import { WORLD } from "../mocks/world";
import { addPrompt, makeTenant, makeUser, type Tenant } from "./helpers";

let mocks: Awaited<ReturnType<typeof startMocks>>;
const today = new Date().toISOString().slice(0, 10);
const f = lastDays(28);
beforeAll(async () => {
  mocks = await startMocks(4708, 4768);
  mockEnv(mocks.url);
});
afterAll(async () => {
  mocks.close();
  await closeDb();
});
beforeEach(async () => {
  await db()`truncate research_cache, runs, answers, mentions, citations, raw_answers, daily_metrics, cost_ledger, prompts, credit_ledger, organisations, snapshots, rate_limits, platform_alerts, email_log cascade`;
  Object.assign(dfs, { override: null, day: null, model: "mock-model-1", delayMs: 0 });
  llm.reply = null;
  llm.calls.length = 0;
});
async function tracked(name: string, rivals = true, prompts = WORLD.prompts): Promise<Tenant> {
  const t = await makeTenant(name, { brand: WORLD.brand.name, domain: WORLD.brand.domain });
  if (rivals) await db()`insert into brands ${db()(WORLD.competitors.map((c) => ({ organisation_id: t.orgId, project_id: t.projectId, kind: "competitor", name: c.name, domains: [c.domain] })))}`;
  for (const p of prompts) await addPrompt(t, p, { topic: /subscription/.test(p) ? "Subscriptions" : null });
  await scheduleRuns(today, t.projectId);
  for (let i = 0; i < 3; i++) {
    await submitRuns();
    await pollRuns();
  }
  return t;
}

describe("prompts", () => {
  it("imports a CSV, keeps the good rows and says why the rest were refused", async () => {
    const t = await makeTenant("Import", { plan: "agency" });
    const rows = readImport(
      `Prompt,Country,Topic,Tags,Frequency\n"best coffee, delivered",GB,Beans,"a;b",weekly\nask jane@example.com about beans,GB,,,\nbest beans,ZZ,,,\nbest coffee in paris,FR,,,\n`,
    );
    const r = await addPrompts(t.ctx, rows);
    expect(r.added).toHaveLength(2);
    expect(r.refused.map((x) => x.why).join(" ")).toMatch(/email.*ZZ|ZZ.*email/s);
    const [p] = await db()`select text, tags, frequency, topic from prompts where country = 'GB'`;
    expect(p).toEqual({ text: "best coffee, delivered", tags: ["a", "b"], frequency: "weekly", topic: "Beans" });
    expect((await db()`select language from prompts where country = 'FR'`)[0].language).toBe("fr");
    expect((await addPrompts(t.ctx, rows)).duplicates).toBe(2);
  });
  it("reads pasted lists and resolves a city to a real place", async () => {
    expect(readImport("1. best beans\n- best decaf\n\n").map((r) => r.text)).toEqual(["best beans", "best decaf"]);
    const t = await makeTenant("City");
    expect((await addPrompts(t.ctx, [{ text: "coffee near me", city: "leeds" }])).added).toHaveLength(1);
    expect((await db()`select city from prompts`)[0].city).toMatch(/^Leeds,/);
    expect((await addPrompts(t.ctx, [{ text: "coffee near me", city: "Atlantis" }])).refused[0].why).toMatch(/could not find/);
  });
  it("refuses a whole import that goes over the plan, and a paused prompt frees its place", async () => {
    const t = await makeTenant("Quota");
    await expect(
      addPrompts(
        t.ctx,
        Array.from({ length: 21 }, (_, i) => ({ text: `question number ${i}` })),
      ),
    ).rejects.toThrow(/20 prompts/);
    expect((await db()`select count(*)::int as n from prompts`)[0].n).toBe(0);
    const { added } = await addPrompts(
      t.ctx,
      Array.from({ length: 20 }, (_, i) => ({ text: `question number ${i}` })),
    );
    await editPrompts(t.ctx, [added[0]], { status: "paused" });
    expect((await addPrompts(t.ctx, [{ text: "one more" }])).added).toHaveLength(1);
    await expect(editPrompts(t.ctx, [added[0]], { status: "active" })).rejects.toThrow(/20 prompts/);
  });
  it("suggests prompts for approval without tracking them", async () => {
    const t = await makeTenant("Suggest", { brand: WORLD.brand.name, domain: WORLD.brand.domain });
    expect(await suggestPrompts(t.ctx, "website")).toBeGreaterThan(3);
    const list = await suggestions(t.ctx);
    expect(list.every((p) => p.status === undefined || p.status === "suggested")).toBe(true);
    expect(await scheduleRuns(today)).toBe(0);
  });
});

describe("brands", () => {
  it("suggests a rival only when answers keep naming it, then reads stored answers again", async () => {
    const t = await tracked("Rivals", false);
    expect(await findNewCompetitors(t.projectId)).toBeGreaterThan(0);
    const found = (await allBrands(t.ctx)).filter((b) => b.status === "suggested");
    expect(found.map((b) => b.name)).toContain("Old Quay Roasters");
    await decideBrand(t.ctx, found[0].id, true);
    await runJob("reanalyse", { projectId: t.projectId });
    expect((await db()`select count(*)::int as n from mentions where brand_id = ${found[0].id}`)[0].n).toBeGreaterThan(0);
    await decideBrand(t.ctx, found[1].id, false);
    await findNewCompetitors(t.projectId);
    expect((await db()`select status from brands where id = ${found[1].id}`)[0].status).toBe("rejected");
  });
  it("keeps one main brand and refuses duplicates and bad addresses", async () => {
    const t = await makeTenant("Brands");
    await saveBrand(t.ctx, { kind: "competitor", name: "Rival" });
    await expect(saveBrand(t.ctx, { kind: "competitor", name: "rival" })).rejects.toThrow(/already/);
    await expect(saveBrand(t.ctx, { kind: "own", name: "Second" })).rejects.toThrow(/one main brand/);
    await expect(saveBrand(t.ctx, { kind: "competitor", name: "Bad", domains: ["not a site"] })).rejects.toThrow(/website address/);
    await expect(removeBrand(t.ctx, t.ownBrandId)).rejects.toThrow(/cannot be removed/);
  });
});

describe("measures and sources", () => {
  it("gives the same figures on every screen", async () => {
    const t = await tracked("Measures");
    const [s, byEngine, table, lines, types, sources, fac] = await Promise.all([
      summary(t.ctx, f),
      breakdown(t.ctx, f, "engine"),
      promptTable(t.ctx, f),
      series(t.ctx, f),
      sourceTypes(t.ctx, f),
      sourceTable(t.ctx, f, "domain"),
      facets(t.ctx),
    ]);
    const n = s.own?.now.mentionRate;
    expect(n?.n).toBeGreaterThan(40);
    expect(byEngine.reduce((x, b) => x + (b.own.mentionRate?.n ?? 0), 0)).toBe(n?.n);
    expect(table.reduce((x, p) => x + (p.metrics?.mentionRate?.n ?? 0), 0)).toBe(n?.n);
    expect(lines.find((l) => l.own)?.points.at(-1)?.value).toBeCloseTo(n?.value as number, 6);
    const direct = await listAnswers(t.ctx, { mentioned: t.ownBrandId, limit: 200 });
    expect(direct.length).toBe(Math.round((n?.value as number) * (n?.n as number)));
    expect(types.length).toBeGreaterThan(2);
    expect(sources.rows[0].key).toBeTruthy();
    expect(JSON.stringify(fac)).toContain("Subscriptions");
  });
  it("lists gaps only where a rival is named and we are not", async () => {
    const t = await tracked("Gaps");
    const gaps = await citationGap(t.ctx, f);
    expect(gaps.length).toBeGreaterThan(0);
    expect(gaps.some((g) => g.domain === WORLD.brand.domain)).toBe(false);
    for (const g of gaps) expect(g.rivals.length).toBeGreaterThan(0);
    for (const g of await mentionGap(t.ctx, f)) expect(g).toBeTruthy();
  });
  it("opens a stored answer, and never another workspace's", async () => {
    const t = await tracked("Reader");
    const other = await makeTenant("Stranger");
    const [a] = await listAnswers(t.ctx, { limit: 1 });
    expect((await getAnswer(t.ctx, a.id))?.answer.id).toBe(a.id);
    expect(await getAnswer(other.ctx, a.id)).toBeNull();
  });
});

describe("setting up", () => {
  it("fills in the form from the home page, then starts tracking", async () => {
    const t = await makeTenant("Setup", { brand: "Unnamed", domain: WORLD.brand.domain });
    const d = await discover(t.ctx);
    expect(d).toMatchObject({ source: "model", brand: "Setup" }); // never replaces what the customer typed
    expect(d.aliases).toContain(WORLD.brand.name);
    await finishSetup(t.ctx, { brand: d.brand, aliases: d.aliases, industry: d.industry, competitors: d.competitors, prompts: d.prompts.map((p) => p.text) });
    expect((await db()`select count(*)::int as n from runs`)[0].n).toBeGreaterThan(10);
  });
  it("still works when the site cannot be read or no model is connected", async () => {
    const t = await makeTenant("Offline", { domain: "nowhere.invalid" });
    expect((await discover(t.ctx)).note).toMatch(/could not read/);
    const key = process.env.LLM_API_KEY;
    delete process.env.LLM_API_KEY;
    const s = await makeTenant("NoModel", { domain: WORLD.brand.domain });
    expect(await discover(s.ctx)).toMatchObject({ source: "page", competitors: [] });
    process.env.LLM_API_KEY = key;
  });
});

describe("free check", () => {
  const input = { email: "visitor@example.com", brand: WORLD.brand.name, domain: WORLD.brand.domain, sells: "coffee beans", ip: "198.51.100.7", source: "app" as const };
  it("keeps the short version short, and links to one workspace", async () => {
    const { token } = await startSnapshot(input);
    const row = await snapshotByToken(token);
    await runSnapshot(row?.id);
    const pub = await publicSnapshot(token);
    expect(pub).toMatchObject({ status: "done", checked: 6 });
    expect(JSON.stringify(pub)).not.toMatch(/answers|quote|sources/);
    const a = await makeTenant("ClaimA"),
      b = await makeTenant("ClaimB");
    expect(await claimSnapshot(token, a.orgId)).toBe(true);
    expect(await claimSnapshot(token, b.orgId)).toBe(false);
    const calls = dfs.posts.length;
    const again = await snapshotByToken((await startSnapshot(input)).token);
    await runSnapshot(again?.id);
    expect(dfs.posts.length).toBe(calls); // the same question is not bought twice in a day
  });
  it("limits each visitor and each domain", async () => {
    delete process.env.DISABLE_RATE_LIMITS;
    for (let i = 0; i < 3; i++) await startSnapshot({ ...input, domain: `site${i}.example` });
    await expect(startSnapshot({ ...input, domain: "site9.example" })).rejects.toThrow(/too many|limit|tomorrow|later/i);
    await expect(startSnapshot({ ...input, ip: "198.51.100.8", sells: "call 07700 900123" })).rejects.toThrow(/personal/);
  });
  it("lets the website start one with its own key and nothing else", async () => {
    process.env.SNAPSHOT_API_KEY = "test-snapshot-key";
    const post = (auth: string, body: unknown) => snapshotApi(new Request("http://x/api/v1/snapshots", { method: "POST", headers: { authorization: auth }, body: JSON.stringify(body) }));
    const body = { email: "web@example.com", brand: input.brand, domain: input.domain, sells: input.sells, turnstile_token: "ok", visitor_ip: "198.51.100.20" };
    expect((await post("Bearer wrong", body)).status).toBe(401);
    expect((await post("Bearer test-snapshot-key", { brand: "x" })).status).toBe(400);
    const ok = await post("Bearer test-snapshot-key", body);
    expect(ok.status).toBe(202);
    const { token, signup_url } = await ok.json();
    expect(signup_url).toContain(token);
    expect((await snapshotStatus(new Request("http://x"), { params: Promise.resolve({ token }) })).status).toBe(200);
    expect((await snapshotStatus(new Request("http://x"), { params: Promise.resolve({ token: "snap_nope" }) })).status).toBe(404);
  });
});

describe("housekeeping", () => {
  it("deletes old data by plan, and keeps a shared answer until nobody needs it", async () => {
    const t = await tracked("Old", true, ["best beans"]);
    const u = await tracked("Older", true, ["best beans"]);
    const back = new Date(Date.now() - 500 * 86_400_000).toISOString().slice(0, 10);
    await db()`select app.ensure_partitions(20, 1)`;
    await db()`insert into daily_metrics (organisation_id, project_id, day, prompt_id, engine, country, brand_id, valid_answers, no_answer, failed_runs, answers_with_citations, mentions, citations, position_sum, position_weight, sentiment_sum, sentiment_n, recommended, judged) select ${t.orgId}, ${t.projectId}, ${back}, id, 'chatgpt', 'GB', ${t.ownBrandId}, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 from prompts where project_id = ${t.projectId}`;
    const n = (await db()`select count(*)::int as n from raw_answers`)[0].n;
    await applyRetention();
    expect((await db()`select count(*)::int as n from daily_metrics where day = ${back}`)[0].n).toBe(0);
    expect((await db()`select count(*)::int as n from raw_answers`)[0].n).toBe(n);
    await db()`delete from organisations where id = ${u.orgId}`;
    expect((await getAnswer(t.ctx, (await listAnswers(t.ctx, { limit: 1 }))[0].id))?.answer).toBeTruthy();
  });
  it("removes a cancelled workspace only after the promised wait", async () => {
    const t = await makeTenant("Gone", { status: "canceled" });
    await db()`update subscriptions set cancelled_at = now() - interval '5 days' where organisation_id = ${t.orgId}`;
    expect(await purgeCancelled()).toBe(0);
    await db()`update subscriptions set cancelled_at = now() - interval '400 days' where organisation_id = ${t.orgId}`;
    expect(await purgeCancelled()).toBe(1);
  });
  it("keeps data for as long as the workspace chose, within its plan", async () => {
    const t = await tracked("Short", true, ["best beans"]);
    const details = { name: "Short", billingEmail: "bills@example.com", currency: "GBP" };
    await expect(updateOrganisation(t.ctx, { ...details, retentionMonths: 600 })).rejects.toThrow(/Choose between 1 and/);
    await updateOrganisation(t.ctx, { ...details, retentionMonths: 1 });
    await db()`select app.ensure_partitions(4, 1)`;
    await db()`update daily_metrics set day = day - 60 where project_id = ${t.projectId}`;
    await applyRetention();
    expect((await db()`select count(*)::int as n from daily_metrics where project_id = ${t.projectId}`)[0].n).toBe(0);
  });
  it("asks for company sign-in only from people who are not owners, and only for a domain you proved", async () => {
    const t = await makeTenant("Signs");
    const [other, viewer] = [await makeTenant("Elsewhere"), await makeUser("viewer")];
    await expect(updateSso(t.ctx, { domain: null, required: true })).rejects.toThrow(/domain first/);
    await expect(updateSso(t.ctx, { domain: "signs.example", required: true })).rejects.toThrow(/Verify that you own/);
    for (const o of [t, other])
      await db()`insert into verified_domains (organisation_id, project_id, domain, token, verified_at) values (${o.orgId}, ${o.projectId}, 'signs.example', ${o.orgId}, now())`;
    await updateSso(t.ctx, { domain: "signs.example", required: true });
    await expect(updateSso(other.ctx, { domain: "signs.example", required: false })).rejects.toThrow(/already uses that domain/);
    await db()`insert into members (organisation_id, user_id, role) values (${t.orgId}, ${viewer}, 'viewer')`;
    const [owner, member] = [await orgContext(t.userId, t.orgId), await orgContext(viewer, t.orgId)];
    expect([needsSso(owner, { sso: false }), needsSso(member, { sso: false }), needsSso(member, { sso: true })]).toEqual([false, true, false]);
    await expect(updateSso(member, { domain: null, required: false })).rejects.toThrow();
  });
  it("records who changed what, and nobody can rewrite it", async () => {
    const t = await makeTenant("Logged");
    await updateOrganisation(t.ctx, { name: "Logged", billingEmail: "a@example.com", currency: "GBP", retentionMonths: null });
    const [row] = await auditLog(t.ctx);
    expect(row).toMatchObject({ action: "workspace.updated", user_id: t.userId });
    for (const change of ["update audit_log set action = 'x'", "delete from audit_log"]) await expect(withSession(t.ctx.session, (tx) => tx.unsafe(change))).rejects.toThrow(/permission denied/);
    expect(await auditLog((await makeTenant("Nosy")).ctx)).toHaveLength(0);
  });
  it("warns the owner once when a workspace nears its cost cap", async () => {
    process.env.PLATFORM_ADMIN_EMAILS = "owner@example.com";
    const t = await makeTenant("Costly");
    await db()`insert into cost_ledger (organisation_id, feature, provider, kind, cost_usd) values (${t.orgId}, 'tracking', 'x', 'scheduled', 9999)`;
    await noteCostCaps();
    expect(await sendPlatformAlerts()).toBe(1);
    expect(await sendPlatformAlerts()).toBe(0);
  });
});

describe("demo workspace", () => {
  it("can be read by anyone signed in and changed by nobody", async () => {
    const t = await makeTenant("Demo");
    await db()`update organisations set is_demo = true where id = ${t.orgId}`;
    await addPrompt(t, "best beans");
    const ctx = await projectContext(await makeUser("visitor"), t.projectId);
    expect(await promptTable(ctx, f)).toHaveLength(1);
    await expect(addPrompts(ctx, [{ text: "sneaky prompt" }])).rejects.toThrow();
    expect(await scheduleRuns(today)).toBe(0);
  });
});
