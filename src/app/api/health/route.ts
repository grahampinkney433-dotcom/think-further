import { db } from "@/lib/db";
import { jobHealth } from "@/services/health";

export const dynamic = "force-dynamic";
/** For uptime checks. The plain address answers for the app and database. `?jobs=1` also fails when background jobs are late, which nothing inside the app could report. */
export async function GET(req: Request) {
  const headers = { "cache-control": "no-store" };
  try {
    await db()`select 1`;
    const late = (await jobHealth()).filter((j) => j.late).map((j) => j.id);
    const fail = late.length > 0 && new URL(req.url).searchParams.get("jobs") === "1";
    return Response.json({ ok: !fail, database: "up", jobs: late.length ? "late" : "on time", late }, { status: fail ? 503 : 200, headers });
  } catch {
    return Response.json({ ok: false, database: "down" }, { status: 503, headers });
  }
}
