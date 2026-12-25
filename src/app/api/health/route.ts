import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
/** For the uptime check. Says whether the app can reach its database and whether background jobs are running. */
export async function GET() {
  try {
    const [r] = await db()`select (select max(started_at) from job_runs) as last_job`;
    const minutes = r.last_job ? Math.round((Date.now() - new Date(r.last_job).getTime()) / 60_000) : null;
    return Response.json({ ok: true, database: "up", jobs: minutes === null ? "never run" : minutes > 30 ? "late" : "running" }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false, database: "down" }, { status: 503 });
  }
}
