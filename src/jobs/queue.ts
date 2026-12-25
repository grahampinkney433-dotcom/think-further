import { after } from "next/server";
import { optional } from "@/lib/env";
import { log } from "@/lib/log";

export type JobName =
  | "schedule"
  | "submit"
  | "poll"
  | "judge"
  | "housekeeping"
  | "check"
  | "start_project"
  | "reanalyse"
  | "snapshot"
  | "competitors"
  | "sync"
  | "audit"
  | "crawl"
  | "alerts"
  | "reports"
  | "recommend"
  | "workflows"
  | "workflow_run"
  | "measure_changes"
  | "watch";
/** Puts work in the background: through Inngest when it is connected, otherwise in this process after the reply is sent. */
export async function enqueue(name: JobName, payload: Record<string, unknown> = {}): Promise<void> {
  if (process.env.APP_ENV === "test" && process.env.RUN_JOBS !== "true") return;
  if (optional("INNGEST_EVENT_KEY")) {
    const { inngest } = await import("./client");
    await inngest.send({ name: `app/${name}`, data: payload });
    return;
  }
  const work = async () => {
    const { runJob } = await import("./index");
    await runJob(name, payload).catch((e) => log("error", "job.failed", { name, reason: (e as Error).message }));
  };
  try {
    after(work);
  } catch {
    void work(); // outside a request, such as a script
  }
}
