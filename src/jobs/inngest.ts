import { inngest } from "./client";
import { JOBS, runJob } from "./index";
import type { JobName } from "./queue";

export const functions = Object.entries(JOBS).map(([name, job]) =>
  inngest.createFunction(
    { id: name, name: job.description, concurrency: { limit: job.concurrency ?? 5 }, retries: 2, triggers: [{ event: `app/${name}` }, ...(job.cron ? [{ cron: job.cron }] : [])] },
    async ({ event }) => runJob(name as JobName, (event?.data as Record<string, unknown>) ?? {}),
  ),
);
