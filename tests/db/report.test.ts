import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as exportRoute } from "@/app/api/export/workspace/route";
import { POST as mcpRoute } from "@/app/api/mcp/route";
import { GET as apiGet, POST as apiPost } from "@/app/api/v1/[...path]/route";
import { GET as openapiRoute } from "@/app/api/v1/openapi.json/route";
import { closeDb, db, json, type Row } from "@/lib/db";
import { addDays, isoDay } from "@/lib/format";
import { alertEvents, checkProject, markRead, saveRule, unread } from "@/services/alerts";
import { brandingFor, dnsLookup, domainProof, reportHost, saveBranding, setReportDomain, verifyReportDomain } from "@/services/branding";
import { checklist, hideChecklist } from "@/services/checklist";
import { projectContext } from "@/services/context";
import { blocksFor, createDashboard, dashboard, dashboardFilter, dashboards, saveDashboard, saveView } from "@/services/dashboards";
import { DATASETS, dataset, workspaceExport } from "@/services/exports";
import { OPERATIONS } from "@/services/operations";
import { createApiKey, pitchTo, revokeApiKey } from "@/services/organisations";
import { portfolio } from "@/services/portfolio";
import { lastPeriod, report, runs, saveBrief, saveReport, sendDue, sendNow, stopLink, stopReport } from "@/services/reports";
import { countView, createShare, openShare, revokeShare, shares, unlockShare } from "@/services/shares";
import { addEndpoint } from "@/services/webhooks";
import { mockEnv } from "../mock-env";
import { hooks, sent, startMocks } from "../mocks/server";
import { addPrompt, makeTenant, makeUser, refresh, type Tenant } from "./helpers";

let mocks: Awaited<ReturnType<typeof startMocks>>;
const today = isoDay();
beforeAll(async () => {
  mocks = await startMocks(4716, 4731);
  mockEnv(mocks.url);
});
afterAll(async () => {
  mocks.close();
  await closeDb();
});
beforeEach(async () => {
  await db()`truncate runs, answers, mentions, citations, raw_answers, daily_metrics, prompts, organisations, rate_limits, email_log, usage_counters cascade`;
  sent.length = 0;
  hooks.length = 0;
});

/** Daily counts for you and one competitor, so the sums are easy to check by hand. */
async function results(t: Tenant, rate: (daysAgo: number) => { you: number; rival: number }, days = 70): Promise<{ prompt: string; rival: string }> {
  const prompt = await addPrompt(t, "best coffee subscription uk");
  const [b] =
    await db()`insert into brands (organisation_id, project_id, kind, name, domains) values (${t.orgId}, ${t.projectId}, 'competitor', 'Old Quay Roasters', '{oldquay.example}') returning id`;
  const rows: Row[] = [];
  for (let i = 0; i < days; i++)
    for (const [brand, mentions] of [
      [t.ownBrandId, rate(i).you],
      [b.id, rate(i).rival],
    ])
      rows.push({
        organisation_id: t.orgId,
        project_id: t.projectId,
        prompt_id: prompt,
        brand_id: brand,
        engine: "chatgpt",
        country: "GB",
        day: addDays(today, -i),
        valid_answers: 20,
        mentions,
        answers_with_citations: 10,
        citations: Math.round((mentions as number) / 2),
        recommended: mentions,
        judged: 20,
        position_sum: mentions,
        position_weight: mentions,
        sentiment_sum: 0,
        sentiment_n: 0,
      });
  const [{ columns }] = await db()`select array_agg(column_name::text) as columns from information_schema.columns where table_name = 'daily_metrics'`;
  await db()`insert into daily_metrics ${db()(rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => columns.includes(k)))) as never)}`;
  return { prompt, rival: b.id };
}
const flat = () => ({ you: 10, rival: 5 });
const order = (t: Tenant, extra: Row = {}) =>
  db()`insert into orders ${db()({ organisation_id: t.orgId, project_id: t.projectId, source_system: "csv", external_id: Math.random().toString(36), ordered_at: new Date(Date.now() - 86_400_000), gross: 90, currency: "GBP", channel: "ai", engine: "chatgpt", ...extra } as never)}`;
const input = (o: Row = {}) => ({
  name: "Client report",
  sections: ["headline", "competitors", "revenue"],
  cadence: "weekly",
  recipients: ["owner@client.example"],
  intro: "Here is your week.",
  includeRevenue: true,
  attachPdf: true,
  enabled: true,
  filter: {},
  ...o,
});
const old = (id: string) => db()`update reports set created_at = now() - interval '40 days' where id = ${id}`;
const api = (path: string, key: string, body?: unknown) => {
  const args = { params: Promise.resolve({ path: path.split("?")[0].split("/") }) };
  const req = new Request(`http://localhost/api/v1/${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${key}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return body ? apiPost(req, args) : apiGet(req, args);
};

describe("scheduled reports (P53, D7)", () => {
  it("delivers a branded report on schedule, once, with the PDF attached", async () => {
    const t = await makeTenant("Reporter", { plan: "agency" });
    await results(t, flat);
    await saveBranding(t.ctx, { primary: "#3B2417", accent: "#8A4B1F", headingFont: "Lora", bodyFont: "Inter", cover: "", sender: "Acme Agency", replyTo: "hello@acme.example", hidePoweredBy: true });
    const id = await saveReport(t.ctx, input({ recipients: ["owner@client.example", "second@client.example"] }));
    await old(id);
    expect(await sendDue(today)).toMatchObject({ reports: 1, failed: 0 });
    expect(sent).toHaveLength(2);
    const m = sent[0];
    expect(m.from).toMatch(/^"?Acme Agency"? </);
    expect(m.subject).toContain("Client report");
    expect(m.html).toContain("#3B2417");
    expect(m.html).not.toMatch(/Powered by Alugence/i);
    expect(m.html).toContain("50%");
    const pdf = Buffer.from(m.attachments?.[0].content ?? "", "base64");
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(5_000);
    // The next run finds nothing to send.
    expect(await sendDue(today)).toMatchObject({ reports: 0 });
    expect(sent).toHaveLength(2);
    expect((await runs(t.ctx, id))[0]).toMatchObject({ ...lastPeriod("weekly"), deliveries: [{ status: "sent" }, { status: "sent" }] });
    // A week later the next one goes.
    await sendDue(addDays(today, 7));
    expect(sent).toHaveLength(4);
  });
  it("says Powered by Alugence until the plan allows it to be removed", async () => {
    const t = await makeTenant("Small", { plan: "starter" });
    await expect(saveBranding(t.ctx, { primary: "#112233", accent: "#112233", headingFont: "Lora", bodyFont: "Inter", cover: "", sender: "", replyTo: "", hidePoweredBy: true })).rejects.toThrow(
      /Growth and Agency/,
    );
    expect((await brandingFor(t.ctx)).poweredBy).toBe(true);
    // Moving down a plan brings it back, even if it was switched off before.
    await db()`update brand_kits set hide_powered_by = true where project_id = ${t.projectId}`;
    expect((await brandingFor(t.ctx)).poweredBy).toBe(true);
  });
  it("leaves money out when asked, sends on demand, and lets a reader stop it", async () => {
    const t = await makeTenant("Quiet");
    await results(t, flat);
    await order(t);
    const id = await saveReport(t.ctx, input({ includeRevenue: false, attachPdf: false, cadence: "manual" }));
    await sendNow(t.ctx, id);
    expect(sent).toHaveLength(1);
    expect(sent[0].attachments ?? []).toHaveLength(0);
    expect(JSON.stringify((await db()`select blocks from report_runs where report_id = ${id}`)[0].blocks)).not.toMatch(/£90|revenue/i);
    const link = new URL(stopLink(id, "owner@client.example"));
    expect(await stopReport(link.searchParams.get("t") ?? "")).toBe("Client report");
    expect((await report(t.ctx, id)).recipients).toEqual([]);
    expect(await stopReport("nonsense")).toBeNull();
    await expect(sendNow(t.ctx, id)).rejects.toThrow(/at least one email/);
  });
  it("sends the Monday brief with what changed, what it is worth and the jobs", async () => {
    const t = await makeTenant("Briefed");
    await results(t, (d) => ({ you: d < 14 ? 16 : 6, rival: 8 }));
    await saveBrief(t.ctx, ["boss@briefed.example"], true);
    await db()`update reports set created_at = now() - interval '40 days'`;
    expect(await sendDue(today)).toMatchObject({ briefs: 1, failed: 0 });
    expect(sent[0].subject).toContain("Monday brief");
    for (const x of ["What changed", "for this week", "Stop these emails"]) expect(sent[0].html).toContain(x);
    await sendDue(today);
    expect(sent).toHaveLength(1);
  });
  it("does not send for a plan that has ended", async () => {
    const t = await makeTenant("Lapsed");
    const id = await saveReport(t.ctx, input());
    await old(id);
    await db()`update subscriptions set status = 'canceled', current_period_end = now() - interval '9 days' where organisation_id = ${t.orgId}`;
    expect(await sendDue(today)).toMatchObject({ reports: 0 });
    expect(sent).toHaveLength(0);
  });
});

describe("alerts (P17, P54)", () => {
  const all = ["visibility_drop", "competitor_overtakes", "new_negative_claim", "lost_citation", "bot_blocked"];
  it("finds each kind, tells every channel, and does not repeat itself", async () => {
    const t = await makeTenant("Alerted", { plan: "growth" });
    const { prompt } = await results(t, (d) => (d < 8 ? { you: 4, rival: 15 } : { you: 16, rival: 5 }));
    await addEndpoint(t.ctx, { kind: "webhook", url: "https://hooks.alerted.example/in" });
    for (const k of all) await saveRule(t.ctx, k, { enabled: true, channels: ["email", "webhook"], emails: ["me@alerted.example"], threshold: null });
    // A page that was linked last week and not this week.
    const from = { organisation_id: t.orgId, project_id: t.projectId };
    for (let i = 0; i < 4; i++)
      await db()`insert into citations ${db()({ ...from, answer_id: crypto.randomUUID(), answered_on: addDays(today, -9 - i), prompt_id: prompt, engine: "chatgpt", brand_id: t.ownBrandId, position: 1, url: `https://${t.ctx.project.domain}/guide`, domain: t.ctx.project.domain, host: t.ctx.project.domain, source_type: "owned" } as never)}`;
    await db()`insert into corrections ${db()({ ...from, subject: "monthly price", wrong_claim: "It costs £25", correct_value: "£17 a month", status: "open", severity: "high", severity_score: 9, answers: 3, first_seen: today, last_seen: today } as never)}`;
    await db()`insert into audit_issues ${db()({ ...from, url: `https://${t.ctx.project.domain}/robots.txt`, check_id: "bot:OAI-SearchBot", severity: "high", message: "OAI-SearchBot cannot read your site.", found: "Disallow: /", fix: "Allow it", status: "open" } as never)}`;
    expect(await checkProject(t.projectId, today)).toBe(5);
    const events = await alertEvents(t.ctx);
    expect(new Set(events.map((e) => e.kind))).toEqual(new Set(all));
    expect(events.find((e) => e.kind === "visibility_drop")?.title).toContain("20%, down from 80%");
    expect(sent).toHaveLength(5);
    expect(hooks).toHaveLength(5);
    expect(hooks[0].headers["alugence-signature"]).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    expect(await checkProject(t.projectId, today)).toBe(0);
    expect(sent).toHaveLength(5);
    expect(await unread(t.ctx)).toBe(5);
    await markRead(t.ctx);
    expect(await unread(t.ctx)).toBe(0);
  });
  it("stays quiet about normal variation, and below the person's own limit", async () => {
    const t = await makeTenant("Calm");
    await results(t, (d) => ({ you: d < 8 ? 9 : 10, rival: 5 }));
    await saveRule(t.ctx, "visibility_drop", { enabled: true, channels: ["email"], emails: ["me@calm.example"], threshold: 1 });
    expect(await checkProject(t.projectId, today)).toBe(0);
    await db()`update daily_metrics set mentions = 5 where project_id = ${t.projectId} and brand_id = ${t.ownBrandId} and day > ${addDays(today, -8)}`;
    await saveRule(t.ctx, "visibility_drop", { enabled: true, channels: ["email"], emails: ["me@calm.example"], threshold: 40 });
    expect(await checkProject(t.projectId, today)).toBe(0);
    await saveRule(t.ctx, "visibility_drop", { enabled: true, channels: ["email"], emails: ["me@calm.example"], threshold: 5 });
    expect(await checkProject(t.projectId, today)).toBe(1);
  });
});

describe("dashboards and shared links (P51, P52)", () => {
  it("keeps layouts and views, and refuses a broken layout", async () => {
    const t = await makeTenant("Boards");
    await results(t, flat);
    const id = await createDashboard(t.ctx, "", "client");
    await saveDashboard(t.ctx, id, "Mine", {
      filter: { range: "90" },
      widgets: [
        { key: "text", title: "Hello", text: "Words" },
        { key: "trend", metric: "citationRate" },
      ],
    });
    const d = await dashboard(t.ctx, id);
    const blocks = await blocksFor(t.ctx, dashboardFilter(d.config), d.config.widgets, true);
    expect(blocks.map((b) => b.body.type)).toEqual(["text", "line"]);
    await expect(saveDashboard(t.ctx, id, "Mine", { widgets: [{ key: "secret" }] })).rejects.toThrow();
    await saveView(t.ctx, "Last quarter", "visibility", "range=90");
    await expect(saveView(t.ctx, "Bad", "settings", "")).rejects.toThrow();
    expect((await dashboards(t.ctx, "view"))[0].config).toMatchObject({ page: "visibility", query: "range=90" });
    expect(await dashboards(t.ctx)).toHaveLength(1);
  });
  it("opens only with the right link, password and date, and shows no money unless asked", async () => {
    const [a, b] = [await makeTenant("Sharer"), await makeTenant("Stranger")];
    await results(a, flat);
    await order(a);
    const id = await createDashboard(a.ctx, "Client", "shop");
    await expect(createShare(b.ctx, id, { name: "", days: null, password: "", showRevenue: false })).rejects.toThrow();
    const make = async (o: Row = {}) => (await createShare(a.ctx, id, { name: "x", days: 30, password: "", showRevenue: false, ...o })).split("/s/")[1];
    const plain = await openShare(await make(), undefined, null);
    if (plain.state !== "open") throw new Error(plain.state);
    const d = await dashboard(plain.ctx, id);
    const hidden = JSON.stringify(await blocksFor(plain.ctx, dashboardFilter(d.config), d.config.widgets, plain.share.show_revenue));
    expect(hidden).not.toContain("£90");
    const shown = await openShare(await make({ showRevenue: true }), undefined, null);
    if (shown.state !== "open") throw new Error(shown.state);
    const money = await blocksFor(shown.ctx, dashboardFilter(d.config), d.config.widgets, shown.share.show_revenue);
    expect(JSON.stringify(money)).toContain("£90");
    // The link's own session can never read a single order, or anyone else's project.
    const { read } = await import("@/services/context");
    expect(await read(shown.ctx, (tx) => tx`select * from orders`)).toHaveLength(0);
    expect(await read(shown.ctx, (tx) => tx`select * from projects where id = ${b.projectId}`)).toHaveLength(0);

    const locked = await make({ password: "open-sesame" });
    expect((await openShare(locked, undefined, null)).state).toBe("locked");
    await expect(unlockShare(locked, "wrong-one", "203.0.113.9")).rejects.toThrow(/not right/);
    const pass = await unlockShare(locked, "open-sesame", "203.0.113.9");
    expect((await openShare(locked, pass, null)).state).toBe("open");
    expect((await openShare(await make({ password: "other-one" }), pass, null)).state).toBe("locked");

    const ended = await make();
    await db()`update share_links set expires_at = now() - interval '1 minute' where token_hash = encode(sha256(${ended}::bytea), 'hex')`;
    expect((await openShare(ended, undefined, null)).state).toBe("expired");
    expect((await openShare("s_not-a-real-link-at-all-000", undefined, null)).state).toBe("missing");
    const gone = await make();
    const list = await shares(a.ctx);
    await countView(list[0].id);
    await revokeShare(a.ctx, list[0].id);
    expect((await openShare(gone, undefined, null)).state).toBe("missing");
    // A customer's own address shows only that customer's links.
    expect((await openShare(await make(), undefined, "reports.other.example")).state).toBe("missing");
  });
  it("proves who owns a report address before using it", async () => {
    const [a, b] = [await makeTenant("Owner", { plan: "agency" }), await makeTenant("Taker", { plan: "agency" })];
    await setReportDomain(b.ctx, "reports.owner.example");
    await setReportDomain(a.ctx, "reports.owner.example");
    dnsLookup.txt = async () => [[domainProof(b.projectId)]];
    dnsLookup.cname = async () => [`${reportHost()}.`];
    await expect(verifyReportDomain(a.ctx)).rejects.toThrow(/TXT/);
    dnsLookup.txt = async () => [[domainProof(a.projectId)]];
    await verifyReportDomain(a.ctx);
    await expect(setReportDomain(b.ctx, "reports.owner.example")).rejects.toThrow(/already/);
    const url = await createShare(a.ctx, await createDashboard(a.ctx, "", "overview"), { name: "", days: 7, password: "", showRevenue: false });
    expect(url).toMatch(/^https:\/\/reports\.owner\.example\/s\/s_/);
    expect((await openShare(url.split("/s/")[1], undefined, "reports.owner.example")).state).toBe("open");
  });
});

describe("API and MCP (P55)", () => {
  it("answers with the brand's own numbers, and nobody else's", async () => {
    const [a, b] = [await makeTenant("Apia"), await makeTenant("Apib")];
    await results(a, flat);
    await results(b, () => ({ you: 1, rival: 1 }));
    await order(a);
    const key = await createApiKey(a.ctx, { name: "Test", canWrite: false, projectIds: null });
    const list = await (await api("projects", key)).json();
    expect(list.items.map((p: Row) => p.id)).toEqual([a.projectId]);
    const o = await (await api(`projects/${a.projectId}/overview?range=28`, key)).json();
    expect(o.brands.find((x: Row) => x.is_you).now.mention_rate).toMatchObject({ value: 0.5 });
    expect((await api(`projects/${b.projectId}/overview`, key)).status).toBe(404);
    expect((await api("projects/not-an-id/overview", key)).status).toBe(404);
    expect((await api(`projects/${a.projectId}/overview?from=yesterday`, key)).status).toBe(400);
    expect((await api("projects", "alk_not-a-real-key-000000000000")).status).toBe(401);
    // Totals yes, single orders no.
    expect(JSON.stringify(await (await api(`projects/${a.projectId}/revenue`, key)).json())).toContain("90");
    expect((await api(`projects/${a.projectId}/export?dataset=orders`, key)).status).toBe(403);
    const csv = await api(`projects/${a.projectId}/export?dataset=daily_metrics&format=csv&range=7`, key);
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect((await csv.text()).split("\n")[0]).toContain("valid_answers");
    await revokeApiKey(a.ctx, (await db()`select id from api_keys`)[0].id);
    expect((await api("projects", key)).status).toBe(401);
  });
  it("runs every reading operation, and writes only with a key that can write", async () => {
    const t = await makeTenant("Writer");
    await results(t, flat);
    const [ro, rw] = [await createApiKey(t.ctx, { name: "R", canWrite: false, projectIds: null }), await createApiKey(t.ctx, { name: "W", canWrite: true, projectIds: [t.projectId] })];
    for (const o of OPERATIONS.filter((x) => !x.write)) {
      const r = await api(`projects/${t.projectId}/${o.path}${o.name === "export_data" ? "?dataset=prompts" : ""}`, ro);
      expect([o.name, r.status]).toEqual([o.name, 200]);
    }
    expect((await api(`projects/${t.projectId}/notes`, ro, { day: today, text: "Launch" })).status).toBe(403);
    expect((await api(`projects/${t.projectId}/notes`, rw, { day: today, text: "Launch" })).status).toBe(200);
    expect(await db()`select text from annotations where project_id = ${t.projectId}`).toMatchObject([{ text: "Launch" }]);
  });
  it("stops at the day's allowance and charges nothing past it", async () => {
    const t = await makeTenant("Busy");
    const key = await createApiKey(t.ctx, { name: "K", canWrite: false, projectIds: null });
    await api(`projects/${t.projectId}/tasks`, key);
    const limit = t.ctx.access.plan.fairUse.apiCallsPerDay;
    await db()`update usage_counters set used = ${limit} where organisation_id = ${t.orgId} and metric = 'api_calls'`;
    const r = await api(`projects/${t.projectId}/tasks`, key);
    expect(r.status).toBe(429);
    expect((await r.json()).error.message).toContain("2,000 API calls a day");
    expect((await db()`select used from usage_counters where organisation_id = ${t.orgId} and metric = 'api_calls'`)[0].used).toBe(limit);
  });
  it("works with a real MCP client, and counts towards the same limit", async () => {
    const [t, other] = [await makeTenant("Mcp"), await makeTenant("Other")];
    await results(t, flat);
    const connect = async (key: string) => {
      const client = new Client({ name: "test", version: "1" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), {
          requestInit: { headers: { authorization: `Bearer ${key}` } },
          fetch: (url, init) => mcpRoute(new Request(url, init)),
        }),
      );
      return client;
    };
    const ro = await connect(await createApiKey(t.ctx, { name: "R", canWrite: false, projectIds: null }));
    const names = (await ro.listTools()).tools.map((x) => x.name);
    expect(names).toEqual(expect.arrayContaining(["list_projects", "get_overview", "list_source_gaps"]));
    expect(names).not.toContain("add_task");
    const seen = await ro.callTool({ name: "list_projects", arguments: {} });
    expect(JSON.stringify(seen)).toContain(t.projectId);
    expect(JSON.stringify(seen)).not.toContain(other.projectId);
    const o = await ro.callTool({ name: "get_overview", arguments: { project_id: t.projectId } });
    expect(JSON.stringify(o.structuredContent)).toContain('"value":0.5');
    expect((await ro.callTool({ name: "get_overview", arguments: { project_id: other.projectId } })).isError).toBe(true);
    const rw = await connect(await createApiKey(t.ctx, { name: "W", canWrite: true, projectIds: null }));
    await rw.callTool({ name: "add_task", arguments: { project_id: t.projectId, title: "Write the guide" } });
    expect(await db()`select title from tasks where project_id = ${t.projectId}`).toMatchObject([{ title: "Write the guide" }]);
    expect((await db()`select used from usage_counters where organisation_id = ${t.orgId} and metric = 'api_calls'`)[0].used).toBe(2);
  });
  it("describes itself", async () => {
    const doc = await (await openapiRoute()).json();
    expect(doc.openapi).toMatch(/^3\.1/);
    expect(Object.keys(doc.paths)).toHaveLength(new Set(OPERATIONS.map((o) => o.path)).size + 1);
  });
});

describe("exports", () => {
  it("gives every table to the team, and never answer text or another workspace", async () => {
    const [a, b] = [await makeTenant("Exa"), await makeTenant("Exb")];
    await results(a, flat);
    await results(b, flat);
    await order(a, { external_id: "A-1" });
    await order(b, { external_id: "B-1" });
    const f = { from: addDays(today, -27), to: today };
    for (const k of Object.keys(DATASETS)) {
      const d = await dataset(a.ctx, k, f, { limit: 5000 });
      expect(Object.keys(d.columns).length).toBeGreaterThan(3);
      for (const r of d.rows) expect(Object.keys(r).sort()).toEqual(Object.keys(d.columns).sort());
      expect(JSON.stringify(d.rows)).not.toContain("B-1");
    }
    expect((await dataset(a.ctx, "daily_metrics", f, { limit: 10 })).more).toBe(true);
    let text = "";
    await workspaceExport(a.ctx, async (s) => {
      text += s;
    });
    const all = JSON.parse(text);
    expect(all.orders).toHaveLength(1);
    expect(all.daily_metrics.length).toBe(140);
    expect(text).not.toContain(b.projectId);
    expect(text).not.toMatch(/token_enc|secret_enc|password_hash|key_hash/);
    const viewer = await makeUser("viewer");
    await db()`insert into members (organisation_id, user_id, role) values (${a.orgId}, ${viewer}, 'viewer')`;
    await expect(workspaceExport(await projectContext(viewer, a.projectId), async () => {})).rejects.toThrow();
    expect(exportRoute).toBeTypeOf("function");
  });
});

describe("agency view, pitches and set-up (P56, P59, P65)", () => {
  it("sums up each client the person may see", async () => {
    const t = await makeTenant("Agency", { plan: "agency" });
    await results(t, (d) => ({ you: d < 28 ? 14 : 6, rival: 5 }));
    await order(t);
    const [row] = await portfolio(t.userId, [{ id: t.projectId, name: "Agency", domain: "a.example", kind: "client" }] as never);
    expect(row).toMatchObject({ mentionRate: { value: 0.7 }, change: { up: true, points: 40 }, revenue: { observed: 90, currency: "GBP" }, alerts: 0 });
  });
  it("turns a pitch into a client, or gives it more time", async () => {
    const t = await makeTenant("Pitchy", { plan: "agency" });
    await db()`update projects set kind = 'pitch', pitch_ends_on = ${today} where id = ${t.projectId}`;
    await pitchTo(await refresh(t), "extend");
    expect((await db()`select pitch_ends_on::text as d from projects where id = ${t.projectId}`)[0].d > today).toBe(true);
    await pitchTo(await refresh(t), "client");
    expect((await db()`select kind, pitch_ends_on from projects where id = ${t.projectId}`)[0]).toMatchObject({ kind: "client", pitch_ends_on: null });
  });
  it("ticks set-up steps only when they are really done", async () => {
    const t = await makeTenant("Fresh");
    const done = async () => (await checklist(t.ctx))?.steps.filter((s) => s.done).map((s) => s.key);
    expect(await done()).toEqual([]);
    await addPrompt(t, "best tea shop");
    await saveBrief(t.ctx, ["x@fresh.example"], true);
    expect(await done()).toEqual(["prompts", "report"]);
    await hideChecklist(t.ctx);
    expect((await checklist(t.ctx))?.hidden).toBe(true);
    const viewer = await makeUser("viewer");
    await db()`insert into members (organisation_id, user_id, role) values (${t.orgId}, ${viewer}, 'viewer')`;
    expect(await checklist(await projectContext(viewer, t.projectId))).toBeNull();
    expect(json).toBeTypeOf("function");
  });
});
