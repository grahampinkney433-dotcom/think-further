import { PLAN_IDS, plan, plans } from "@/lib/config";
import { db, json } from "@/lib/db";

export type TenantRow = {
  id: string;
  name: string;
  plan: string;
  status: string;
  revenue: number;
  cost: number;
  fee: number;
  margin: number | null;
  cap: number;
  answers: number;
  failed: number;
  created_at: string;
};

/** Costs come from the ledger. Revenue is the plan's list price for a live subscription, before tax and discounts. */
export async function tenants(): Promise<TenantRow[]> {
  const rows = await db()`select o.id, o.name, o.created_at, coalesce(s.plan, 'starter') as plan, coalesce(s.status, 'none') as status,
      coalesce((select sum(cost_usd) from cost_ledger c where c.organisation_id = o.id and c.created_at >= now() - interval '30 days'), 0) as cost,
      (select count(*) from runs r where r.organisation_id = o.id and r.status = 'done' and r.created_at >= now() - interval '30 days') as answers,
      (select count(*) from runs r where r.organisation_id = o.id and r.status = 'failed' and r.created_at >= now() - interval '30 days') as failed
    from organisations o left join subscriptions s on s.organisation_id = o.id where not o.is_demo order by cost desc limit 500`;
  return rows.map((r) => {
    const paying = ["active", "past_due"].includes(r.status);
    const p = plan(paying || r.status === "canceled" ? r.plan : "trial");
    const revenue = paying ? p.priceUsd : 0;
    const fee = revenue ? revenue * plans.cardFee.percent + plans.cardFee.fixed : 0;
    return {
      ...(r as any),
      cost: Number(r.cost),
      answers: Number(r.answers),
      failed: Number(r.failed),
      revenue,
      fee,
      margin: revenue ? (revenue - fee - Number(r.cost)) / revenue : null,
      cap: p.costCapUsd,
    };
  });
}
export async function costByEngine() {
  return db()`select provider, coalesce(engine, feature) as what, kind, count(*) as calls, sum(cost_usd) as cost, sum(cost_usd) / nullif(count(*), 0) as each
    from cost_ledger where created_at >= now() - interval '30 days' group by 1, 2, 3 order by cost desc`;
}
export async function failures() {
  return db()`select engine, count(*) filter (where status = 'failed') as failed, count(*) filter (where status in ('done','failed')) as finished,
      (array_agg(error order by finished_at desc) filter (where error is not null))[1] as last_error
    from runs where created_at >= now() - interval '7 days' group by engine order by failed desc`;
}
export async function funnel() {
  const [r] = await db()`select
    (select count(*) from snapshots where created_at >= now() - interval '30 days') as snapshots,
    (select count(*) from prospects where created_at >= now() - interval '30 days') as leads,
    (select count(*) from prospects p where not exists (select 1 from profiles a join members m on m.user_id = a.id and m.role = 'owner' join subscriptions s on s.organisation_id = m.organisation_id and s.stripe_subscription_id is not null where a.email = p.email)) as leads_no_trial,
    (select count(*) from profiles where created_at >= now() - interval '30 days') as signups,
    (select count(*) from subscriptions where status = 'trialing') as trials,
    (select count(*) from subscriptions where status in ('active','past_due')) as paying,
    (select count(distinct organisation_id) from audit_log where action = 'billing.status' and target = 'trialing') as ever_trialled,
    (select count(distinct organisation_id) from audit_log where action = 'billing.status' and target = 'active' and detail->>'from' = 'trialing') as converted,
    (select count(*) from subscriptions where status = 'canceled' and cancelled_at >= now() - interval '30 days') as churned,
    (select coalesce(sum(cost_usd), 0) from cost_ledger where created_at >= date_trunc('day', now())) as spent_today,
    (select count(*) from runs where status in ('queued','submitted')) as waiting`;
  return r;
}
export async function platformState() {
  const flags = Object.fromEntries((await db()`select key, value from platform_flags`).map((f) => [f.key, f.value]));
  const alerts = await db()`select * from platform_alerts order by id desc limit 20`;
  const jobs = await db()`select distinct on (name) name, started_at, finished_at, ok, detail from job_runs order by name, started_at desc`;
  return { kill: flags.kill_switch === true, cap: Number(flags.daily_cap_usd ?? plans.globalDailySpendCapUsd), note: String(flags.status_note ?? ""), alerts, jobs };
}
export async function setFlag(userId: string, key: "kill_switch" | "daily_cap_usd" | "status_note", value: boolean | number | string): Promise<void> {
  await db()`insert into platform_flags (key, value, updated_by) values (${key}, ${json(db(), value)}, ${userId}) on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
}
export { PLAN_IDS };
