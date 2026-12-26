import { db } from "@/lib/db";
import { comingSoon } from "@/lib/features";
import { type Ctx, read, write } from "./context";

export type Step = { key: string; title: string; why: string; path: string; done: boolean };
/** Every tick is worked out from what is stored, so a step can never say done when it is not. */
export async function checklist(ctx: Ctx): Promise<{ steps: Step[]; hidden: boolean } | null> {
  if (!["owner", "admin", "editor"].includes(ctx.role) || ctx.organisation.is_demo || ctx.project.kind === "pitch") return null;
  const id = ctx.projectId;
  const [r] = await read(
    ctx,
    (tx) => tx`select
      exists(select 1 from prompts where project_id = ${id} and status = 'active') as prompts,
      exists(select 1 from brands where project_id = ${id} and kind = 'competitor' and status = 'active') as rivals,
      exists(select 1 from brand_facts where project_id = ${id}) as facts,
      exists(select 1 from integrations where project_id = ${id} and status = 'connected') or exists(select 1 from touches where project_id = ${id}) as money,
      exists(select 1 from audits where project_id = ${id} and kind = 'site' and status = 'done') as site,
      exists(select 1 from reports where project_id = ${id} and enabled and cardinality(recipients) > 0) as report,
      (select count(*) from members where organisation_id = ${ctx.organisationId}) > 1 or exists(select 1 from invites where organisation_id = ${ctx.organisationId}) as team,
      (select onboarding->'hidden' ? ${id} from organisations where id = ${ctx.organisationId}) as hidden`,
  );
  const p = `/p/${id}`;
  const steps: Step[] = [
    { key: "prompts", title: "Choose the questions to track", why: "These are what we ask AI assistants for you.", path: `${p}/prompts`, done: r.prompts },
    { key: "rivals", title: "Name your competitors", why: "So you can see who is named instead of you.", path: `${p}/settings/brands`, done: r.rivals },
    {
      key: "money",
      title: comingSoon("ga4") ? "Connect your shop or CRM" : "Connect your shop, CRM or analytics",
      why: "This turns mentions into orders and leads.",
      path: `${p}/settings/integrations`,
      done: r.money,
    },
    { key: "facts", title: "Write down the facts", why: "We compare what AI says about you with these.", path: `${p}/settings/facts`, done: r.facts },
    { key: "site", title: "Check your website", why: "Finds anything that stops AI reading it.", path: `${p}/site`, done: r.site },
    { key: "report", title: "Get the Monday brief", why: "One short email a week.", path: `${p}/reports?view=reports`, done: r.report },
    { key: "team", title: "Invite someone", why: "Every plan has unlimited people.", path: `/o/${ctx.organisationId}/team`, done: r.team },
  ];
  return { steps, hidden: Boolean(r.hidden) };
}
/** The write check runs in a tenant session. The flag itself sits on the workspace, which members cannot edit directly. */
export async function hideChecklist(ctx: Ctx): Promise<void> {
  await write(ctx, async () => {});
  await db()`update organisations set onboarding = jsonb_set(onboarding, '{hidden}', coalesce(onboarding->'hidden', '{}') || ${db().json({ [ctx.projectId]: true })}) where id = ${ctx.organisationId}`;
}
