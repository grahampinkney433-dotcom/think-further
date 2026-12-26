import { randomUUID } from "node:crypto";
import { db, type Row } from "@/lib/db";
import { type Ctx, projectContext } from "@/services/context";

export type Tenant = { userId: string; orgId: string; projectId: string; ownBrandId: string; ctx: Ctx };

export async function makeUser(name = "user"): Promise<string> {
  const id = randomUUID();
  await db()`insert into profiles (id, email, name) values (${id}, ${`${name}-${id}@example.com`}, ${name})`;
  return id;
}
export async function makeTenant(name: string, opts: { plan?: string; status?: string; domain?: string; brand?: string } = {}): Promise<Tenant> {
  const userId = await makeUser(name);
  const [org] = await db()`insert into organisations (name) values (${name}) returning id`;
  await db()`insert into members (organisation_id, user_id, role) values (${org.id}, ${userId}, 'owner')`;
  await db()`insert into subscriptions (organisation_id, plan, status, current_period_start, current_period_end, trial_ends_at)
    values (${org.id}, ${opts.plan ?? "starter"}, ${opts.status ?? "active"}, date_trunc('month', now()), date_trunc('month', now()) + interval '1 month', now() + interval '7 days')`;
  const domain = opts.domain ?? `${name.toLowerCase().replace(/\W+/g, "")}.example`;
  const [project] = await db()`insert into projects (organisation_id, name, domain) values (${org.id}, ${name}, ${domain}) returning id`;
  const [brand] = await db()`insert into brands (organisation_id, project_id, kind, name, domains) values (${org.id}, ${project.id}, 'own', ${opts.brand ?? name}, ${[domain]}) returning id`;
  await db()`insert into brand_kits (project_id, organisation_id) values (${project.id}, ${org.id})`;
  return { userId, orgId: org.id, projectId: project.id, ownBrandId: brand.id, ctx: await projectContext(userId, project.id) };
}
export const refresh = async (t: Tenant): Promise<Ctx> => projectContext(t.userId, t.projectId);
export async function addPrompt(t: Tenant, text: string, extra: Row = {}): Promise<string> {
  const [p] = await db()`insert into prompts ${db()({ organisation_id: t.orgId, project_id: t.projectId, text, country: "GB", ...extra })} returning id`;
  return p.id;
}
