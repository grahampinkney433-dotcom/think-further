import { pool } from "@/lib/http";
import type { Rate } from "@/lib/metrics";
import { trend } from "@/lib/metrics";
import { unread } from "./alerts";
import type { Workspace } from "./auth";
import { projectContext, read } from "./context";
import { lastDays, summary } from "./measure";
import { headline, overview } from "./revenue";

type Numbers = {
  score: number | null;
  mentionRate: Rate | null;
  change: { up: boolean; points: number } | null;
  revenue: { observed: number; currency: string } | null;
  jobs: number;
  alerts: number;
  pitchEnds: string | null;
};
export const EMPTY_ROW: Numbers = { score: null, mentionRate: null, change: null, revenue: null, jobs: 0, alerts: 0, pitchEnds: null };
/** One line per client for the agency view. Each project is read with the person's own access. */
export function portfolio(userId: string, projects: Workspace["projects"]): Promise<(Workspace["projects"][number] & Numbers)[]> {
  const f = lastDays(28);
  return pool(projects, 5, async (p) => {
    const ctx = await projectContext(userId, p.id);
    const [s, o, alerts, [r]] = await Promise.all([
      summary(ctx, f),
      ctx.role === "client" ? null : overview(ctx, f),
      unread(ctx),
      read(ctx, (tx) => tx`select (select count(*)::int from recommendations where project_id = ${p.id} and status = 'open') as jobs, pitch_ends_on::text as ends from projects where id = ${p.id}`),
    ]);
    const now = s.own?.now.mentionRate ?? null,
      was = s.own?.previous?.mentionRate;
    const t = now && was ? trend(now, was) : null;
    const h = o && headline(o);
    return {
      ...p,
      score: s.own?.now.score ?? null,
      mentionRate: now,
      change: t?.certain ? { up: t.direction === "up", points: Math.abs(Math.round(t.change * 100)) } : null,
      revenue: h && { observed: h.observed, currency: h.currency },
      jobs: r.jobs,
      alerts,
      pitchEnds: r.ends,
    };
  });
}
