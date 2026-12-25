import { type CreditAction, creditCost, plans } from "@/lib/config";
import { asService, db, lock, type Tx } from "@/lib/db";
import { forbidden, quotaReached } from "@/lib/errors";
import { assertCanWrite, type OrgCtx } from "./context";

export type Usage = {
  creditsUsed: number;
  creditsLimit: number;
  auditsUsed: number;
  auditsLimit: number;
  promptsUsed: number;
  promptsLimit: number;
  projectsUsed: number;
  projectsLimit: number;
  countriesUsed: number;
  countriesLimit: number | null;
};

export async function usage(ctx: OrgCtx): Promise<Usage> {
  const p = ctx.access.plan;
  const [r] = await db()`select
    (select coalesce(sum(credits), 0) from credit_ledger where organisation_id = ${ctx.organisationId} and period = ${ctx.access.periodStart}) as credits,
    (select coalesce(sum(used), 0) from usage_counters where organisation_id = ${ctx.organisationId} and period = ${ctx.access.periodStart} and metric = 'page_audits') as audits,
    (select count(*) from prompts pr join projects x on x.id = pr.project_id where pr.organisation_id = ${ctx.organisationId} and pr.status = 'active' and x.archived_at is null) as prompts,
    (select count(*) from projects where organisation_id = ${ctx.organisationId} and archived_at is null) as projects,
    (select count(distinct country) from prompts where organisation_id = ${ctx.organisationId} and status = 'active') as countries`;
  return {
    creditsUsed: Number(r.credits),
    creditsLimit: p.credits,
    auditsUsed: Number(r.audits),
    auditsLimit: p.pageAudits,
    promptsUsed: Number(r.prompts),
    promptsLimit: p.prompts,
    projectsUsed: Number(r.projects),
    projectsLimit: p.projects,
    countriesUsed: Number(r.countries),
    countriesLimit: p.countries,
  };
}

/** Takes credits before the work starts. The lock stops two requests spending the same credit. */
export async function spendCredits(ctx: OrgCtx, action: CreditAction, times = 1, reference?: string): Promise<number> {
  assertCanWrite(ctx);
  const cost = creditCost(action) * times;
  return asService(async (tx) => {
    await lock(tx, `credits:${ctx.organisationId}`);
    const [{ used }] = await tx`select coalesce(sum(credits), 0) as used from credit_ledger where organisation_id = ${ctx.organisationId} and period = ${ctx.access.periodStart}`;
    if (Number(used) + cost > ctx.access.plan.credits) throw quotaReached(`This needs ${cost} action credits and you have ${Math.max(0, ctx.access.plan.credits - Number(used))} left this month.`);
    const [row] = await tx`insert into credit_ledger (organisation_id, period, action, credits, user_id, reference)
      values (${ctx.organisationId}, ${ctx.access.periodStart}, ${action}, ${cost}, ${ctx.userId}, ${reference ?? null}) returning id`;
    return row.id as number;
  });
}
/** Gives credits back when the work failed through no fault of the customer. */
export async function refundCredits(ctx: OrgCtx, ledgerId: number): Promise<void> {
  await db()`insert into credit_ledger (organisation_id, period, action, credits, user_id, reference)
    select organisation_id, period, action || ':refund', -credits, user_id, ${`refund:${ledgerId}`} from credit_ledger
    where id = ${ledgerId} and organisation_id = ${ctx.organisationId}
      and not exists (select 1 from credit_ledger where reference = ${`refund:${ledgerId}`})`;
}
/** Spends credits, runs the work, and refunds if it throws. */
export async function withCredits<T>(ctx: OrgCtx, action: CreditAction, work: () => Promise<T>, times = 1): Promise<T> {
  const id = await spendCredits(ctx, action, times);
  try {
    return await work();
  } catch (e) {
    await refundCredits(ctx, id);
    throw e;
  }
}

export async function spendMeter(ctx: OrgCtx, metric: "page_audits" | "api_calls" | "bot_hits", amount: number, limit: number, message: string, period = ctx.access.periodStart): Promise<void> {
  const rows = await db()`insert into usage_counters (organisation_id, period, metric, used) values (${ctx.organisationId}, ${period}, ${metric}, ${amount})
    on conflict (organisation_id, period, metric) do update set used = usage_counters.used + ${amount} where usage_counters.used + ${amount} <= ${limit} returning used`;
  if (!rows.length || Number(rows[0].used) > limit) {
    if (rows.length) await db()`update usage_counters set used = used - ${amount} where organisation_id = ${ctx.organisationId} and period = ${period} and metric = ${metric}`;
    throw quotaReached(message);
  }
}

/** Call inside the transaction that adds prompts. Counts after the insert, so a race cannot slip past. */
export async function assertPromptQuota(tx: Tx, ctx: OrgCtx): Promise<void> {
  const [r] = await tx`select count(*) as prompts, count(distinct country) as countries from prompts where organisation_id = ${ctx.organisationId} and status = 'active'`;
  const { prompts, countries, name } = ctx.access.plan;
  if (Number(r.prompts) > prompts) throw quotaReached(`The ${name} plan tracks ${prompts} prompts. Pause some, or move to a bigger plan.`);
  if (countries !== null && Number(r.countries) > countries)
    throw quotaReached(`The ${name} plan covers ${countries} ${countries === 1 ? "country" : "countries"}. Remove one, or move to a bigger plan.`);
}

// ---------- real money ----------
export type SpendKind = "scheduled" | "extra" | "platform";
export type Reservation = { id: number };

/** Books the expected cost before an outside call. Returns null, and records why, when a cap or the kill switch says no. */
export async function reserveSpend(input: {
  organisationId: string | null;
  projectId?: string | null;
  feature: string;
  provider: string;
  engine?: string;
  kind: SpendKind;
  estimateUsd: number;
  capUsd: number | null;
  since?: string;
  reference?: string;
}): Promise<Reservation | null> {
  return asService(async (tx) => {
    await lock(tx, "spend:global");
    const [state] = await tx`select
      (select value from platform_flags where key = 'kill_switch') as kill,
      coalesce((select (value #>> '{}')::numeric from platform_flags where key = 'daily_cap_usd'), ${plans.globalDailySpendCapUsd}) as cap,
      (select coalesce(sum(cost_usd), 0) from cost_ledger where created_at >= date_trunc('day', now())) as today`;
    if (state.kill === true) return null;
    if (Number(state.today) + input.estimateUsd > Number(state.cap)) {
      await alertOnce(tx, `global-cap:${new Date().toISOString().slice(0, 10)}`, `The daily spend cap of $${state.cap} has been reached. Outside calls have stopped until midnight UTC.`);
      return null;
    }
    if (input.organisationId && input.capUsd !== null) {
      const since = input.since ?? `${new Date().toISOString().slice(0, 7)}-01`;
      const [{ spent }] = await tx`select coalesce(sum(cost_usd), 0) as spent from cost_ledger where organisation_id = ${input.organisationId} and created_at >= ${since}::date`;
      const next = Number(spent) + input.estimateUsd;
      if (next >= input.capUsd * plans.costAlertThreshold) await alertOnce(tx, `tenant-80:${input.organisationId}:${since}`, `Workspace ${input.organisationId} has used 80% of its monthly cost cap.`);
      if (next > input.capUsd) {
        await alertOnce(tx, `tenant-100:${input.organisationId}:${since}`, `Workspace ${input.organisationId} has reached its monthly cost cap. Paid extras have stopped.`);
        // Scheduled tracking inside the plan's quota carries on. It is what the customer has paid for.
        if (input.kind !== "scheduled") return null;
      }
    }
    const [row] = await tx`insert into cost_ledger (organisation_id, project_id, feature, provider, engine, kind, cost_usd, estimated, reference)
      values (${input.organisationId}, ${input.projectId ?? null}, ${input.feature}, ${input.provider}, ${input.engine ?? null}, ${input.kind}, ${input.estimateUsd}, true, ${input.reference ?? null}) returning id`;
    return { id: row.id };
  });
}
export async function settleSpend(r: Reservation, actualUsd: number, units: Record<string, unknown> = {}): Promise<void> {
  await db()`update cost_ledger set cost_usd = ${actualUsd}, estimated = false, units = ${db().json(units as never)} where id = ${r.id}`;
}
export async function alertOnce(tx: Tx, key: string, message: string): Promise<void> {
  await tx`insert into platform_alerts (key, message) values (${key}, ${message}) on conflict (key) do nothing`;
}
/** Reserve, call, settle. The usual way to make a paid call for a customer. */
export async function paid<T>(
  ctx: OrgCtx & { projectId?: string },
  input: { feature: string; provider: string; engine?: string; kind?: SpendKind; estimateUsd: number },
  call: () => Promise<{ value: T; costUsd: number; units?: Record<string, unknown> }>,
): Promise<T> {
  const reservation = await reserveSpend({ organisationId: ctx.organisationId, projectId: ctx.projectId, kind: "extra", ...input, capUsd: ctx.access.plan.costCapUsd, since: ctx.access.periodStart });
  if (!reservation) throw forbidden("Paid extras are paused for this workspace for now. Scheduled tracking carries on.");
  try {
    const { value, costUsd, units } = await call();
    await settleSpend(reservation, costUsd, units);
    return value;
  } catch (e) {
    await settleSpend(reservation, (e as { costUsd?: number }).costUsd ?? 0, { failed: true });
    throw e;
  }
}
