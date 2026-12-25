/** Runs a background job by hand: npm run jobs -- poll '{"projectId":"…"}'. With no name, lists them. */
import { existsSync } from "node:fs";
import { JOBS, runJob } from "../src/jobs";
import type { JobName } from "../src/jobs/queue";
import { closeDb, db } from "../src/lib/db";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const [name, payload] = process.argv.slice(2);
if (name === "--loop") {
  // Local development only: does what the scheduler does in production, every few seconds.
  for (;;) {
    for (const job of ["submit", "poll", "judge"] as const) await runJob(job).catch((e) => console.error(job, e.message));
    await db()`delete from job_runs where name in ('submit', 'poll', 'judge') and started_at < now() - interval '10 minutes'`;
    await new Promise((r) => setTimeout(r, 4000));
  }
}
if (!name) for (const [k, j] of Object.entries(JOBS)) console.log(`${k.padEnd(16)} ${(j.cron ?? "on demand").padEnd(16)} ${j.description}`);
else console.log(JSON.stringify(await runJob(name as JobName, payload ? JSON.parse(payload) : {}), null, 2));
await closeDb();
