import { z } from "zod";
import { classifyDeclared, classifyVisit, DECLARED_OPTIONS, engineOfHost, engineOfSource, pathOf } from "@/lib/attribution";
import { db, type Row } from "@/lib/db";
import { isUnder } from "@/lib/domains";
import { UserError } from "@/lib/errors";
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
export const Collected = z.discriminatedUnion("t", [Touch, Said]);

/** Stores an AI visit or a "How did you hear about us?" answer sent by the script on a customer's site. No IP address, cookie or browser detail is kept. */
export async function collect(input: unknown, origin: string | null, ip: string): Promise<void> {
  const parsed = Collected.safeParse(input);
  if (!parsed.success) throw new UserError("Not understood");
  const b = parsed.data;
  await rateLimit("collect", ip, 60, 60);
  const [p] =
    await db()`select p.id, p.organisation_id, p.domain, array(select unnest(domains) from brands where project_id = p.id and kind <> 'competitor') as domains from projects p join organisations o on o.id = p.organisation_id where public_key = ${b.k} and archived_at is null and not o.is_demo`;
  const host = hostOf(origin);
  if (!p || !host || ![p.domain, ...p.domains].some((d: string) => isUnder(host, d))) throw new UserError("This key is not for this website.", 403);
  await rateLimit("collect-project", p.id, 20_000, 3600);
  const at: Row = { organisation_id: p.organisation_id, project_id: p.id };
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
