import { z } from "zod";
import { classifyDeclared, classifyVisit, DECLARED_OPTIONS, engineOfHost, engineOfSource, pathOf } from "@/lib/attribution";
import { db, type Row } from "@/lib/db";
import { isUnder } from "@/lib/domains";
import { UserError } from "@/lib/errors";
import { audit, type Ctx, read, write } from "./context";
import { cleanAnswer } from "./integrations";
import { rateLimit } from "./ratelimit";

const Touch = z.object({
  t: z.literal("touch"),
  k: z.string().max(60),
  ref: z.string().regex(/^[\w-]{16,64}$/),
  page: z.string().max(2000),
  from: z.string().max(2000).default(""),
  consent: z.boolean().default(false),
});
const Said = z.object({
  t: z.literal("heard"),
  k: z.string().max(60),
  answer: z.string().min(1).max(300),
  record: z.string().max(200).nullish(),
  kind: z.enum(["order", "lead", "unknown"]).default("unknown"),
});
export const AGENT_SIGNS = {
  webdriver: "The browser says a program is driving it",
  no_movement: "It clicked without moving the mouse",
  dead_centre: "It clicked the exact centre",
  instant_click: "It pressed and let go faster than a person can",
  instant_typing: "Whole phrases appeared in one go",
} as const;
const Agent = z.object({
  t: z.literal("agent"),
  k: z.string().max(60),
  page: z.string().max(2000),
  signs: z
    .array(z.enum(Object.keys(AGENT_SIGNS) as [keyof typeof AGENT_SIGNS]))
    .min(1)
    .max(5),
});
export const Collected = z.discriminatedUnion("t", [Touch, Said, Agent]);

/** Stores an AI visit or a "How did you hear about us?" answer sent by the script on a customer's site. No IP address, cookie or browser detail is kept. */
export async function collect(input: unknown, origin: string | null, ip: string): Promise<void> {
  const parsed = Collected.safeParse(input);
  if (!parsed.success) throw new UserError("Not understood");
  const b = parsed.data;
  await rateLimit("collect", ip, 60, 60);
  const [p] =
    await db()`select p.id, p.organisation_id, p.domain, p.watch_agents, array(select unnest(domains) from brands where project_id = p.id and kind <> 'competitor') as domains from projects p join organisations o on o.id = p.organisation_id where public_key = ${b.k} and archived_at is null and not o.is_demo`;
  const host = hostOf(origin);
  if (!p || !host || ![p.domain, ...p.domains].some((d: string) => isUnder(host, d))) throw new UserError("This key is not for this website.", 403);
  await rateLimit("collect-project", p.id, 20_000, 3600);
  const at: Row = { organisation_id: p.organisation_id, project_id: p.id };
  if (b.t === "agent") {
    // Counts only, and only once the customer has switched this on. One weak sign on its own is not enough.
    const signs = [...new Set(b.signs)].sort();
    if (!p.watch_agents || !(signs.includes("webdriver") || signs.length > 1)) return;
    await db()`insert into agent_visits ${db()({ ...at, day: new Date().toISOString().slice(0, 10), page: (pathOf(b.page) ?? "/").slice(0, 500), signs: signs.join(",") } as never)} on conflict (project_id, day, page, signs) do update set visits = agent_visits.visits + 1`;
    return;
  }
  if (b.t === "heard") {
    const c = classifyDeclared(b.answer);
    await db()`insert into declared_sources ${db()({ ...at, record_kind: b.kind, record_ref: b.record || null, answer: cleanAnswer(b.answer), engine: c.engine, is_ai: c.isAi } as never)}
      on conflict (project_id, record_kind, record_ref) where record_ref is not null do nothing`;
    return;
  }
  const from = hostOf(b.from);
  const visit = classifyVisit({ referrer: b.from, landing: b.page });
  if (visit.channel !== "ai") return; // only AI visits are stored, whatever the script sends
  await db()`insert into touches ${db()({ ...at, visit_ref: b.ref, engine: visit.engine, landing_page: pathOf(b.page) ?? "/", referrer_host: from && engineOfHost(from) ? from : null, consent: b.consent } as never)} on conflict do nothing`;
}
const hostOf = (v: string | null): string | null => {
  try {
    return new URL(v ?? "").hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};

export { DECLARED_OPTIONS, engineOfSource };

/** P66: visits that behaved like an AI agent using a browser. Estimated: someone using assistive software can look the same. */
export async function agentVisits(
  ctx: Ctx,
  f: { from: string; to: string },
): Promise<{ total: number; pages: { page: string; visits: number }[]; signs: { sign: keyof typeof AGENT_SIGNS; visits: number }[] }> {
  const rows = await read(ctx, (tx) => tx`select page, signs, sum(visits)::int as visits from agent_visits where project_id = ${ctx.projectId} and day between ${f.from} and ${f.to} group by 1, 2`);
  const by = (pick: (r: Row) => string[]) => {
    const n = new Map<string, number>();
    for (const r of rows) for (const k of pick(r)) n.set(k, (n.get(k) ?? 0) + r.visits);
    return [...n].sort((a, b) => b[1] - a[1]);
  };
  return {
    total: rows.reduce((s, r) => s + r.visits, 0),
    pages: by((r) => [r.page])
      .slice(0, 20)
      .map(([page, visits]) => ({ page, visits })),
    signs: by((r) => r.signs.split(",")).map(([sign, visits]) => ({ sign: sign as keyof typeof AGENT_SIGNS, visits })),
  };
}
export const watchAgents = async (ctx: Ctx, on: boolean): Promise<void> => {
  await write(ctx, (tx) => tx`update projects set watch_agents = ${on} where id = ${ctx.projectId}`);
  await audit(ctx, on ? "agent_watch.on" : "agent_watch.off", ctx.project.domain);
};
