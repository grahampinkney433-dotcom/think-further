import { ENGINES, engineName, monitoring, plans } from "@/lib/config";
import { db } from "@/lib/db";

export type State = "working" | "slow" | "down";
export type JobHealth = { id: string; name: string; lastOk: string | null; late: boolean };
export type EngineHealth = { engine: string; name: string; state: State; done: number; failed: number; late: number; lastAnswer: string | null };

/** Whether each background job last finished in good time. A job that has never run counts as late once the platform has any job history older than its limit. */
export async function jobHealth(): Promise<JobHealth[]> {
  const ids = Object.keys(monitoring.jobs);
  const rows = await db()`select name, max(finished_at) filter (where ok) as last_ok from job_runs where name = any(${ids}) group by name`;
  const [{ first }] = await db()`select min(started_at) as first from job_runs`;
  return Object.entries(monitoring.jobs).map(([id, j]) => {
    const last = rows.find((r) => r.name === id)?.last_ok ?? null;
    const since = last ?? first;
    return { id, name: j.name, lastOk: last, late: since ? Date.now() - new Date(since).getTime() > j.lateAfterMinutes * 60_000 : false };
  });
}
export async function engineHealth(): Promise<EngineHealth[]> {
  const e = monitoring.engine;
  const rows = await db()`select engine, count(*) filter (where status = 'done')::int as done, count(*) filter (where status = 'failed')::int as failed,
      count(*) filter (where status in ('queued','submitted') and created_at < now() - make_interval(hours => ${e.waitingHours}))::int as late, max(finished_at) filter (where status = 'done') as last_answer
    from runs where slot = 'scheduled' and created_at >= now() - make_interval(hours => ${e.windowHours}) group by engine`;
  return ENGINES.filter((x) => x.core || x.scheduled).map((x) => {
    const r = rows.find((y) => y.engine === x.id);
    const done = r?.done ?? 0,
      failed = r?.failed ?? 0,
      late = r?.late ?? 0;
    const enough = done + failed + late >= e.minChecks;
    const state: State = enough && !done ? "down" : enough && (failed + late) / (done + failed + late) > e.failureRate ? "slow" : "working";
    return { engine: x.id, name: engineName(x.id), state, done, failed, late, lastAnswer: r?.last_answer ?? null };
  });
}
export async function statusNote(): Promise<string> {
  const [f] = await db()`select value from platform_flags where key = 'status_note'`;
  return typeof f?.value === "string" ? f.value : "";
}

/** Turns anything unhealthy into one alert a day for the owner. */
export async function watchPlatform(): Promise<{ raised: number }> {
  const day = new Date().toISOString().slice(0, 10);
  const [jobs, engines] = await Promise.all([jobHealth(), engineHealth()]);
  const found: [string, string][] = [
    ...jobs
      .filter((j) => j.late)
      .map((j): [string, string] => [
        `job:${j.id}`,
        `Background job "${j.name}" has not finished in time. ${j.lastOk ? `Last good run: ${new Date(j.lastOk).toISOString()}.` : "It has never finished."}`,
      ]),
    ...engines
      .filter((e) => e.state !== "working")
      .map((e): [string, string] => [`engine:${e.engine}`, `${e.name}: ${e.done} answers, ${e.failed} failed and ${e.late} overdue in the last ${monitoring.engine.windowHours} hours.`]),
  ];
  const [s] =
    await db()`select (select value from platform_flags where key = 'daily_cap_usd') as cap, (select coalesce(sum(cost_usd), 0) from cost_ledger where created_at >= date_trunc('day', now())) as spent`;
  const cap = Number(s.cap ?? plans.globalDailySpendCapUsd);
  if (Number(s.spent) >= cap * monitoring.spendWarning) found.push(["spend", `Spending today is $${Number(s.spent).toFixed(2)} of the $${cap} daily cap. Tracking stops for everyone at the cap.`]);
  let raised = 0;
  for (const [key, message] of found) raised += (await db()`insert into platform_alerts (key, message) values (${`${key}:${day}`}, ${message}) on conflict (key) do nothing`).count;
  return { raised };
}
