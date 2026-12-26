import { monitoring } from "@/lib/config";
import { db, json } from "@/lib/db";
import { addDays, isoDay } from "@/lib/format";
import { log } from "@/lib/log";
import { checkClaims } from "@/services/accuracy";
import { checkAll } from "@/services/alerts";
import { judgeAnswers, noteModelChanges, reanalyse, rollup } from "@/services/analysis";
import { buildBenchmarks } from "@/services/benchmarks";
import { sendTrialReminders } from "@/services/billing";
import { findNewCompetitors } from "@/services/brands";
import { systemContext } from "@/services/context";
import { recheckEdge } from "@/services/edge";
import { watchPlatform } from "@/services/health";
import { applyRetention, noteCostCaps, purgeCancelled, sendPlatformAlerts } from "@/services/housekeeping";
import { syncAll, syncOne, updateRates } from "@/services/integrations";
import { measureAll, measureChange } from "@/services/lift";
import { refreshAll } from "@/services/recommend";
import { sendDue } from "@/services/reports";
import { queueMentions, runLookups } from "@/services/research";
import { questionsFromSearch, refreshSegments } from "@/services/segments";
import { accessCheck, runCrawl, weeklyCrawls } from "@/services/site";
import { runSnapshot } from "@/services/snapshots";
import { firstLook, liveProjects, pollRuns, scheduleRuns, submitRuns } from "@/services/tracking";
import { dueWorkflows, runWorkflow } from "@/services/workflows";
import { enqueueMany, type JobName, spreads } from "./queue";

export type Payload = Record<string, any>;
export type Job = { cron?: string; description: string; concurrency?: number; run: (p: Payload) => Promise<unknown> };

/** Every handler can run twice without harm. */
async function recount(day: string): Promise<number> {
  const ids = await liveProjects();
  await rollup(ids.map((project) => ({ project, day })));
  return ids.length;
}
/** Daily work for every live project. On Inngest it is cut into small jobs, because one call may not run for more than five minutes. */
async function perProject(name: JobName, p: Payload, work: (projects: string[]) => Promise<unknown>): Promise<unknown> {
  if (p.projectId) return work([p.projectId]);
  if (p.projectIds) return work(p.projectIds);
  const ids = await liveProjects();
  if (!spreads()) return work(ids);
  const { projectsPerJob: size } = monitoring;
  return {
    queued: await enqueueMany(
      name,
      Array.from({ length: Math.ceil(ids.length / size) }, (_, i) => ({ ...p, projectIds: ids.slice(i * size, (i + 1) * size) })),
    ),
  };
}

export const JOBS: Partial<Record<JobName, Job>> = {
  schedule: { cron: "4 * * * *", concurrency: 1, description: "Creates today's checks for every live workspace", run: async (p) => ({ made: await scheduleRuns(p.day ?? isoDay(), p.projectId) }) },
  submit: { cron: "*/5 * * * *", concurrency: 1, description: "Sends waiting checks to the standard queue", run: () => submitRuns() },
  poll: { cron: "2-59/5 * * * *", concurrency: 1, description: "Collects finished answers", run: () => pollRuns() },
  judge: { cron: "*/10 * * * *", concurrency: 1, description: "Judges sentiment, recommendations and claims", run: (p) => judgeAnswers(p.limit ?? 2000, p.projectId) },
  check: {
    concurrency: 10,
    description: "Runs on-demand checks",
    run: async (p) => {
      for (let i = 0; i < 3; i++) if (!(await submitRuns(100, p.ids)).sent) break;
      return judgeAnswers(200, p.projectId);
    },
  },
  start_project: {
    concurrency: 5,
    description: "First checks for a new project",
    run: async (p) => {
      await scheduleRuns(isoDay(), p.projectId);
      const first = await firstLook(p.projectId);
      if (first.length) await submitRuns(20, first);
      await judgeAnswers(20, p.projectId);
      const rest = await db()`select id from runs where project_id = ${p.projectId} and status = 'queued'`;
      if (rest.length)
        await submitRuns(
          2000,
          rest.map((r) => r.id),
        );
      return { first: first.length, rest: rest.length };
    },
  },
  reanalyse: {
    concurrency: 3,
    description: "Reads stored answers again after a brand changes",
    run: async (p) => {
      const answers = await reanalyse(p.projectId);
      await judgeAnswers(500, p.projectId);
      return { answers };
    },
  },
  competitors: {
    cron: "23 5 * * 1",
    concurrency: 5,
    description: "Suggests competitors that keep appearing in answers",
    run: (p) =>
      perProject("competitors", p, async (projects) => {
        let made = 0;
        for (const id of projects) made += await findNewCompetitors(id);
        return { suggested: made };
      }),
  },
  sync: {
    cron: "41 4 * * *",
    concurrency: 5,
    description: "Brings in visits, orders, leads and exchange rates",
    run: async (p) => {
      const after = async (projects: string[]) => {
        for (const id of projects) {
          const ctx = await systemContext(id);
          await refreshSegments(ctx);
          await questionsFromSearch(ctx);
        }
      };
      if (p.integrationId) {
        const done = await syncOne(p.integrationId);
        await after((await db()`select project_id as id from integrations where id = ${p.integrationId}`).map((r) => r.id as string));
        return done;
      }
      if (!p.projectIds) await updateRates().catch((e) => log("error", "rates.failed", { reason: (e as Error).message }));
      return perProject("sync", p, async (projects) => {
        const done = await syncAll(projects);
        await after(projects);
        return done;
      });
    },
  },
  crawl: {
    cron: "12 1 * * *",
    concurrency: 3,
    description: "Reads customers' websites and looks for problems",
    run: async (p) => {
      if (!p.auditId) return { started: await weeklyCrawls() };
      const done = await runCrawl(p.auditId);
      // The weekly read also asks whether AI crawlers are let in, so a new block is noticed without anyone looking.
      const [a] = await db()`select project_id from audits where id = ${p.auditId}`;
      if (a) await accessCheck(await systemContext(a.project_id)).catch((e) => log("warn", "access_check.failed", { reason: (e as Error).message }));
      return done;
    },
  },
  recommend: {
    cron: "26 6 * * *",
    concurrency: 5,
    description: "Checks claims against the fact sheet, then refreshes the list of what to do",
    run: (p) =>
      perProject("recommend", p, async (projects) => {
        let wrong = 0;
        for (const id of projects) {
          try {
            wrong += (await checkClaims(id)).wrong;
          } catch (e) {
            log("error", "claims.failed", { reason: (e as Error).message });
          }
        }
        return { wrong, refreshed: await refreshAll(projects) };
      }),
  },
  measure_changes: {
    cron: "52 6 * * *",
    concurrency: 5,
    description: "Tests recorded changes against matched prompts",
    run: async (p) => (p.id ? measureChange(p.id) : perProject("measure_changes", p, async (projects) => ({ measured: await measureAll(projects) }))),
  },
  alerts: {
    cron: "8 7 * * *",
    concurrency: 5,
    description: "Looks for drops, lost links, wrong claims and blocked crawlers, and tells people",
    run: (p) => perProject("alerts", p, (projects) => checkAll(projects, p.day)),
  },
  reports: { cron: "24 7 * * *", concurrency: 5, description: "Sends reports and the Monday brief that are due", run: (p) => perProject("reports", p, (projects) => sendDue(p.day, projects)) },
  watch: {
    cron: "37 * * * *",
    concurrency: 1,
    description: "Weekly searches for brand mentions, industry comparisons, and the daily check on pages served to AI crawlers",
    run: async (p) => {
      const today = p.day ?? isoDay();
      const monday = new Date(today).getUTCDay() === 1;
      return {
        queued: monday || p.force ? await queueMentions(today) : 0,
        lookups: await runLookups(),
        benchmarks: p.force || (new Date().getUTCHours() === 5 && monday) ? await buildBenchmarks(today) : null,
        edge: await recheckEdge(p.projectId),
      };
    },
  },
  workflows: { cron: "48 * * * *", concurrency: 1, description: "Starts workflows and routines that are due", run: () => dueWorkflows() },
  workflow_run: { concurrency: 5, description: "Runs one workflow", run: (p) => runWorkflow(p.id) },
  snapshot: { concurrency: 5, description: "Runs a public snapshot", run: (p) => runSnapshot(p.id) },
  monitor: {
    cron: "*/15 * * * *",
    concurrency: 1,
    description: "Looks for late jobs, failing engines and high spending, and emails the owner",
    run: async () => {
      await noteCostCaps();
      const found = await watchPlatform();
      return { ...found, sent: await sendPlatformAlerts() };
    },
  },
  housekeeping: {
    cron: "17 3 * * *",
    concurrency: 1,
    description: "Retention, reminders and deletions",
    run: async () => {
      await db()`select app.ensure_partitions(0, 3)`;
      return {
        counted: await recount(addDays(isoDay(), -1)),
        models: await noteModelChanges(addDays(isoDay(), -1)),
        reminders: await sendTrialReminders(),
        deleted: await applyRetention(),
        purged: await purgeCancelled(),
      };
    },
  },
};

export async function runJob(name: JobName, payload: Payload = {}): Promise<unknown> {
  const job = JOBS[name];
  if (!job) throw new Error(`Unknown job ${name}`);
  const [run] = await db()`insert into job_runs (name) values (${name}) returning id`;
  try {
    const detail = (await job.run(payload)) ?? {};
    await db()`update job_runs set finished_at = now(), ok = true, detail = ${json(db(), detail)} where id = ${run.id}`;
    return detail;
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    await db()`update job_runs set finished_at = now(), ok = false, detail = ${json(db(), { error: reason.slice(0, 500) })} where id = ${run.id}`;
    log("error", "job.failed", { name, reason });
    throw e;
  }
}
