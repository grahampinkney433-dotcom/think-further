import { db, json } from "@/lib/db";
import { addDays, isoDay } from "@/lib/format";
import { log } from "@/lib/log";
import { checkClaims } from "@/services/accuracy";
import { checkAll } from "@/services/alerts";
import { judgeAnswers, noteModelChanges, reanalyse } from "@/services/analysis";
import { buildBenchmarks } from "@/services/benchmarks";
import { sendTrialReminders } from "@/services/billing";
import { findNewCompetitors } from "@/services/brands";
import { systemContext } from "@/services/context";
import { recheckEdge } from "@/services/edge";
import { applyRetention, purgeCancelled, sendPlatformAlerts } from "@/services/housekeeping";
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
import type { JobName } from "./queue";

export type Payload = Record<string, any>;
export type Job = { cron?: string; description: string; concurrency?: number; run: (p: Payload) => Promise<unknown> };

/** Every handler can run twice without harm. */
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
    concurrency: 1,
    description: "Suggests competitors that keep appearing in answers",
    run: async (p) => {
      const projects = p.projectId ? [p.projectId] : await liveProjects();
      let made = 0;
      for (const id of projects) made += await findNewCompetitors(id);
      return { suggested: made };
    },
  },
  sync: {
    cron: "41 4 * * *",
    concurrency: 2,
    description: "Brings in visits, orders, leads and exchange rates",
    run: async (p) => {
      if (!p.integrationId) await updateRates().catch((e) => log("error", "rates.failed", { reason: (e as Error).message }));
      const done = p.integrationId ? await syncOne(p.integrationId) : await syncAll();
      const projects = p.integrationId ? (await db()`select project_id as id from integrations where id = ${p.integrationId}`).map((r) => r.id as string) : await liveProjects();
      for (const id of projects) {
        const ctx = await systemContext(id);
        await refreshSegments(ctx);
        await questionsFromSearch(ctx);
      }
      return done;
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
    concurrency: 1,
    description: "Checks claims against the fact sheet, then refreshes the list of what to do",
    run: async (p) => {
      const ids = p.projectId ? [p.projectId as string] : await liveProjects();
      let wrong = 0;
      for (const id of ids) {
        try {
          wrong += (await checkClaims(id)).wrong;
        } catch (e) {
          log("error", "claims.failed", { reason: (e as Error).message });
        }
      }
      return { wrong, refreshed: await refreshAll(p.projectId) };
    },
  },
  measure_changes: {
    cron: "52 6 * * *",
    concurrency: 1,
    description: "Tests recorded changes against matched prompts",
    run: async (p) => (p.id ? measureChange(p.id) : { measured: await measureAll() }),
  },
  alerts: { cron: "8 7 * * *", concurrency: 1, description: "Looks for drops, lost links, wrong claims and blocked crawlers, and tells people", run: (p) => checkAll(p.projectId, p.day) },
  reports: { cron: "24 7 * * *", concurrency: 1, description: "Sends reports and the Monday brief that are due", run: (p) => sendDue(p.day) },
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
  housekeeping: {
    cron: "17 3 * * *",
    concurrency: 1,
    description: "Retention, reminders, deletions and alerts to the owner",
    run: async () => {
      await db()`select app.ensure_partitions(0, 3)`;
      return {
        models: await noteModelChanges(addDays(isoDay(), -1)),
        reminders: await sendTrialReminders(),
        deleted: await applyRetention(),
        purged: await purgeCancelled(),
        alerts: await sendPlatformAlerts(),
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
