import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as health } from "@/app/api/health/route";
import { runJob } from "@/jobs";
import { closeDb, db } from "@/lib/db";
import { engineHealth, jobHealth, watchPlatform } from "@/services/health";
import { readiness } from "@/services/readiness";
import { scheduleRuns, submitRuns } from "@/services/tracking";
import { mockEnv } from "../mock-env";
import { sent, startMocks } from "../mocks/server";
import { addPrompt, makeTenant } from "./helpers";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/jobs/client", () => ({ inngest: { send } }));
let mocks: Awaited<ReturnType<typeof startMocks>>;
const today = new Date().toISOString().slice(0, 10);
beforeAll(async () => {
  mocks = await startMocks(4714, 4729);
  mockEnv(mocks.url);
  process.env.PLATFORM_ADMIN_EMAILS = "owner@example.com";
});
afterAll(async () => {
  mocks.close();
  await closeDb();
});
beforeEach(async () => {
  await db()`truncate runs, raw_answers, cost_ledger, prompts, organisations, platform_alerts, job_runs, email_log cascade`;
  sent.length = 0;
  send.mockReset();
  vi.unstubAllEnvs();
});
const ran = (name: string, hoursAgo: number, ok = true) =>
  db()`insert into job_runs (name, started_at, finished_at, ok) values (${name}, now() - make_interval(hours => ${hoursAgo}), now() - make_interval(hours => ${hoursAgo}), ${ok})`;
const ask = async (q = "") => {
  const r = await health(new Request(`http://localhost/api/health${q}`));
  return { status: r.status, body: await r.json() };
};

describe("watching the platform", () => {
  it("is calm before the first job, then notices a job that stopped", async () => {
    expect((await jobHealth()).some((j) => j.late)).toBe(false);
    for (const j of ["schedule", "submit", "poll", "judge", "reports", "housekeeping"]) await ran(j, 0);
    expect(await ask("?jobs=1")).toMatchObject({ status: 200, body: { ok: true, jobs: "on time" } });
    await db()`delete from job_runs where name = 'poll'`;
    await ran("poll", 2);
    await ran("poll", 0, false); // a failed run does not count
    expect(await ask("?jobs=1")).toMatchObject({ status: 503, body: { late: ["poll"] } });
    expect((await ask()).status).toBe(200); // the app itself is fine
  });
  it("tells the owner once a day about late jobs, a failing engine and high spending", async () => {
    const t = await makeTenant("Watched", { plan: "agency" });
    for (let i = 0; i < 25; i++) await addPrompt(t, `question ${i}`);
    await scheduleRuns(today);
    await db()`update runs set status = case when engine = 'gemini' then 'failed' else 'done' end, finished_at = now()`;
    await db()`insert into cost_ledger (organisation_id, feature, provider, kind, cost_usd) values (${t.orgId}, 'tracking', 'x', 'scheduled', 45)`;
    await db()`insert into platform_flags (key, value) values ('daily_cap_usd', '50'::jsonb) on conflict (key) do update set value = excluded.value`;
    await ran("poll", 3);
    const by = Object.fromEntries((await engineHealth()).map((e) => [e.engine, e.state]));
    expect(by).toMatchObject({ gemini: "down", chatgpt: "working" });
    await runJob("monitor");
    const text = sent.map((m) => m.html).join(" ");
    expect(text).toMatch(/Collecting answers/);
    expect(text).toMatch(/Gemini: 0 answers, 25 failed/);
    expect(text).toMatch(/\$45\.00 of the \$50 daily cap/);
    const n = sent.length;
    await runJob("monitor");
    expect([(await watchPlatform()).raised, sent.length]).toEqual([0, n]);
  });
});

describe("the launch check", () => {
  it("says what is missing, tries what it can, and never repeats a key", async () => {
    vi.stubEnv("APP_URL", "https://app.test");
    vi.stubEnv("EMAIL_FROM", "Alugence <hello@alugence.ai>");
    vi.stubEnv("PERPLEXITY_API_KEY", "");
    vi.stubEnv("LLM_STRONG_MODEL", "wrong-name");
    const checks = await readiness();
    const by = Object.fromEntries(checks.map((c) => [c.name, c]));
    expect(by.Database.state).toBe("ready");
    expect(by["Answers from DataForSEO"]).toMatchObject({ state: "ready", detail: "Balance $42.50" });
    expect(by.Email).toMatchObject({ state: "ready", detail: "alugence.ai is verified" });
    expect(by["Answers from Perplexity"]).toMatchObject({ state: "missing", detail: "Set PERPLEXITY_API_KEY" });
    expect(by["Analysis and writing"].detail).toMatch(/LLM_STRONG_MODEL/);
    expect(by["Stripe messages"].detail).toMatch(/also needs: checkout\.session\.completed/);
    expect(by["Production mode"].state).toBe("missing"); // the mock server is a test shortcut
    expect(JSON.stringify(checks)).not.toMatch(/sk_test_local|whsec_local|wrong-name/);
  });
});

describe("work at scale", () => {
  it("cuts daily work into small jobs on Inngest", async () => {
    vi.stubEnv("INNGEST_EVENT_KEY", "key");
    const ids = [];
    for (let i = 0; i < 12; i++) ids.push((await makeTenant(`Many ${i}`)).projectId);
    expect(await runJob("alerts")).toEqual({ queued: 3 });
    const jobs = send.mock.calls.flatMap(([e]) => e);
    expect(jobs.every((j) => j.name === "app/alerts" && j.data.projectIds.length <= 5)).toBe(true);
    expect(jobs.flatMap((j) => j.data.projectIds).sort()).toEqual(ids.sort());
    send.mockReset();
    expect(await runJob("alerts", jobs[0].data)).toEqual({ alerts: 0 });
    expect(send).not.toHaveBeenCalled();
  });
  it("puts back what it had no time to send, with the money and the try", async () => {
    const t = await makeTenant("Slow");
    for (let i = 0; i < 3; i++) await addPrompt(t, `slow question ${i}`);
    const made = await scheduleRuns(today);
    await submitRuns(2000, undefined, -1);
    const rows = await db()`select status, attempts from runs`;
    expect(rows).toHaveLength(made);
    expect(rows.every((r) => r.status === "queued" && r.attempts === 0)).toBe(true);
    expect((await db()`select count(*)::int as n from cost_ledger`)[0].n).toBe(0);
    expect((await submitRuns()).sent).toBe(made);
  });
});
