/** Runs one full day for many Starter workspaces against the mock providers, on its own database, and times each job and page query.
 *  Usage: npx tsx scripts/load-test.ts [workspaces] [days of history]. Every question is unique, which is the worst case: nothing is shared. */
import { performance } from "node:perf_hooks";
import postgres from "postgres";
import { mockEnv } from "../tests/mock-env";
import { startMocks } from "../tests/mocks/server";
import { WORLD } from "../tests/mocks/world";
import { migrate } from "./lib/migrate";

const [workspaces, history] = [Number(process.argv[2] ?? 500), Number(process.argv[3] ?? 27)];
const SERVER = process.env.LOAD_DATABASE_SERVER ?? "postgres://postgres@127.0.0.1:54329";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(SERVER)) throw new Error("The load test only runs on a local database");
const admin = postgres(`${SERVER}/postgres`, { max: 1, onnotice: () => {} });
await admin.unsafe("drop database if exists alugence_load");
await admin.unsafe("create database alugence_load");
await admin.end();
const mocks = await startMocks(4811, 4812);
mockEnv(mocks.url);
Object.assign(process.env, { DATABASE_URL: `${SERVER}/alugence_load`, APP_ENV: "test", LOG_LEVEL: "silent", DISABLE_RATE_LIMITS: "true" });
await migrate(process.env.DATABASE_URL as string);

const { db, closeDb } = await import("../src/lib/db");
const { plans } = await import("../src/lib/config");
const { scheduleRuns, submitRuns, pollRuns } = await import("../src/services/tracking");
const { judgeAnswers } = await import("../src/services/analysis");
const { projectContext } = await import("../src/services/context");
const m = await import("../src/services/measure");
const { sourceTable } = await import("../src/services/sources");
const { listAnswers } = await import("../src/services/answers");
const { watchPlatform } = await import("../src/services/health");
const { tenants } = await import("../src/services/admin");
const { addPrompt, makeTenant } = await import("../tests/db/helpers");

const report: [string, string][] = [];
const say = (name: string, value: string) => {
  report.push([name, value]);
  console.log(`${name}: ${value}`);
};
const timed = async <T>(work: () => Promise<T>): Promise<[T, number]> => {
  const t = performance.now();
  return [await work(), (performance.now() - t) / 1000];
};
const today = new Date().toISOString().slice(0, 10);
await db()`insert into platform_flags (key, value) values ('daily_cap_usd', '1000'::jsonb)`;
const limit = plans.plans.starter.prompts;
const all: Awaited<ReturnType<typeof makeTenant>>[] = [];
for (let i = 0; i < workspaces; i += 10)
  all.push(
    ...(await Promise.all(
      Array.from({ length: Math.min(10, workspaces - i) }, async (_, k) => {
        const t = await makeTenant(`Load ${i + k}`, { brand: WORLD.brand.name, domain: WORLD.brand.domain });
        await db()`insert into brands ${db()(WORLD.competitors.map((c) => ({ organisation_id: t.orgId, project_id: t.projectId, kind: "competitor", name: c.name, domains: [c.domain] })))}`;
        for (let n = 0; n < limit; n++) await addPrompt(t, `${WORLD.prompts[n % WORLD.prompts.length]} for team ${i + k}-${n}`);
        return t;
      }),
    )),
  );
say("Workspaces", `${workspaces} on Starter, ${limit} questions each`);
const [made, a] = await timed(() => scheduleRuns(today));
say("Plan the day", `${made} checks in ${a.toFixed(1)} s`);
const passes: { sent: number; submit: number; done: number; poll: number }[] = [];
for (let guard = 0; guard < 500; guard++) {
  const [s, submit] = await timed(() => submitRuns());
  const [p, poll] = await timed(() => pollRuns());
  passes.push({ sent: s.sent, submit, done: p.done, poll });
  if (passes.length % 10 === 0) console.log(`pass ${passes.length}: sent ${s.sent} in ${submit.toFixed(1)} s, collected ${p.done} in ${poll.toFixed(1)} s`);
  if (!s.sent && !p.done && !p.waiting) break;
}
const max = (k: "submit" | "poll") => Math.max(...passes.map((p) => p[k])).toFixed(1);
say("Send and collect", `${passes.length} rounds of up to 2,000, or ${((passes.length * 5) / 60).toFixed(1)} hours at one round every 5 minutes`);
say("Slowest round", `${max("submit")} s to send, ${max("poll")} s to collect and analyse (limit 300 s)`);
const [counts] =
  await db()`select (select count(*) from runs where status = 'done') as done, (select count(*) from runs where status <> 'done') as other, (select count(*) from answers) as answers, (select count(*) from mentions) as mentions, (select count(*) from citations) as citations`;
say("Stored", `${counts.done} finished, ${counts.other} not, ${counts.answers} answers, ${counts.mentions} mentions, ${counts.citations} links`);
const [judged, j] = await timed(() => judgeAnswers(2000));
say("Judge one batch", `${JSON.stringify(judged)} in ${j.toFixed(1)} s`);

for (let d = 1; d <= history; d++) {
  await db()`insert into answers select (jsonb_populate_record(a, jsonb_build_object('id', md5(a.id::text || ${d}::text)::uuid, 'answered_on', a.answered_on - ${d}::int, 'raw_answer_id', md5(a.raw_answer_id::text || ${d}::text)::uuid, 'run_id', null))).* from answers a where a.answered_on = ${today}`.catch(
    (e) => {
      throw new Error(`History: ${(e as Error).message}`);
    },
  );
  await db()`insert into mentions select (jsonb_populate_record(a, jsonb_build_object('id', md5(a.id::text || ${d}::text)::uuid, 'answer_id', md5(a.answer_id::text || ${d}::text)::uuid, 'answered_on', a.answered_on - ${d}::int))).* from mentions a where a.answered_on = ${today}`;
  await db()`insert into citations select (jsonb_populate_record(a, jsonb_build_object('id', md5(a.id::text || ${d}::text)::uuid, 'answer_id', md5(a.answer_id::text || ${d}::text)::uuid, 'answered_on', a.answered_on - ${d}::int))).* from citations a where a.answered_on = ${today}`;
  await db()`insert into daily_metrics select (jsonb_populate_record(a, jsonb_build_object('day', a.day - ${d}::int))).* from daily_metrics a where a.day = ${today}`;
}
await db().unsafe("analyze");
const [size] = await db()`select (select count(*) from answers) as answers, pg_size_pretty(pg_database_size(current_database())) as size`;
say("With history", `${size.answers} answers over ${history + 1} days, ${size.size}`);

const f = m.lastDays(28);
const pages: Record<string, (c: Awaited<ReturnType<typeof projectContext>>) => Promise<unknown>> = {
  Home: (c) => Promise.all([m.summary(c, f), m.series(c, f)]),
  Prompts: (c) => m.promptTable(c, f),
  Sources: (c) => sourceTable(c, f, "domain"),
  Answers: (c) => listAnswers(c, f as never),
};
for (const [name, load] of Object.entries(pages)) {
  const times: number[] = [];
  const queue = Array.from({ length: 200 }, () => all[Math.floor(Math.random() * all.length)]);
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      for (let t = queue.pop(); t; t = queue.pop()) times.push((await timed(async () => load(await projectContext((t as (typeof all)[0]).userId, (t as (typeof all)[0]).projectId))))[1] * 1000);
    }),
  );
  times.sort((x, y) => x - y);
  say(`${name}, 10 people at once`, `middle ${times[100].toFixed(0)} ms, slowest 5% over ${times[190].toFixed(0)} ms`);
}
say("Platform admin", `${(await timed(() => tenants()))[1].toFixed(2)} s`);
say("Health watch", `${(await timed(() => watchPlatform()))[1].toFixed(2)} s`);
console.log(`\n| Step | Result |\n| --- | --- |\n${report.map(([n, v]) => `| ${n} | ${v} |`).join("\n")}`);
await closeDb();
mocks.close();
process.exit(0);
