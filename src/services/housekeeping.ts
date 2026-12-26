import { accessFor, type SubscriptionState } from "@/lib/access";
import { plans } from "@/lib/config";
import { asService, db } from "@/lib/db";
import { optional } from "@/lib/env";
import { sendEmail } from "@/providers/email";
import { esc, p } from "@/providers/email/layout";
import { forgetOldLeads } from "./leads";

/** Deletes what each workspace has chosen, or paid, not to keep. */
export async function applyRetention(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const bump = (k: string, n: number) => {
    counts[k] = (counts[k] ?? 0) + n;
  };
  const orgs = await db()`select o.id, o.retention_months, row_to_json(s) as subscription from organisations o left join subscriptions s on s.organisation_id = o.id where not o.is_demo`;
  for (const o of orgs) {
    const max = accessFor(o.subscription as SubscriptionState | null).plan.retentionMonths || 12;
    const months = Math.min(o.retention_months ?? max, max);
    await asService(async (tx) => {
      const cut = tx`(current_date - make_interval(months => ${months}))::date`;
      for (const [table, column] of [
        ["mentions", "answered_on"],
        ["citations", "answered_on"],
        ["answers", "answered_on"],
        ["daily_metrics", "day"],
        ["fanout_queries", "seen_on"],
        ["claims", "seen_on"],
        ["perceptions", "seen_on"],
        ["product_mentions", "seen_on"],
        ["ad_observations", "seen_on"],
        ["place_observations", "seen_on"],
        ["ranked_threads", "seen_on"],
        ["web_mentions", "seen_on"],
        ["agent_visits", "day"],
        ["workflow_runs", "created_at"],
        ["agent_threads", "created_at"],
        ["runs", "run_on"],
        ["bot_hits", "day"],
        ["referral_daily", "day"],
        ["search_daily", "day"],
        ["google_ai_daily", "day"],
        ["leads", "created_on"],
        ["orders", "ordered_at"],
        ["touches", "seen_at"],
        ["declared_sources", "declared_at"],
      ])
        bump(table, (await tx`delete from ${tx(table)} where organisation_id = ${o.id} and ${tx(column)} < ${cut}`).count);
    });
  }
  // A shared answer goes when the last workspace that used it has let it go.
  await asService(async (tx) => {
    await tx`set local app.retention = 'on'`;
    bump(
      "raw_answers",
      (await tx`delete from raw_answers r where r.answered_on < current_date - 40 and not exists (select 1 from answers a where a.raw_answer_id = r.id and a.answered_on = r.answered_on)`).count,
    );
  });
  bump("snapshots", (await db()`delete from snapshots where created_at < now() - interval '90 days'`).count);
  bump("prospects", await forgetOldLeads());
  bump("research_cache", (await db()`delete from research_cache where expires_at < now()`).count);
  bump("lookups", (await db()`delete from lookups where created_at < now() - interval '60 days'`).count);
  bump("job_runs", (await db()`delete from job_runs where started_at < now() - interval '30 days'`).count);
  bump("rate_limits", (await db()`delete from rate_limits where window_start < now() - interval '2 days'`).count);
  bump("email_log", (await db()`delete from email_log where created_at < now() - interval '400 days'`).count);
  return counts;
}
/** Workspaces whose plan ended long enough ago are deleted, with everything in them. */
export async function purgeCancelled(): Promise<number> {
  const rows =
    await db()`delete from organisations o using subscriptions s where s.organisation_id = o.id and not o.is_demo and s.status = 'canceled' and s.cancelled_at < now() - make_interval(days => ${plans.retentionDaysAfterCancel}) returning o.id`;
  return rows.length;
}
/** Notes each workspace that is close to its monthly cost cap. */
export async function noteCostCaps(): Promise<void> {
  const orgs =
    await db()`select o.id, o.name, row_to_json(s) as subscription, (select coalesce(sum(cost_usd), 0) from cost_ledger c where c.organisation_id = o.id and c.created_at >= date_trunc('month', now())) as cost from organisations o join subscriptions s on s.organisation_id = o.id where not o.is_demo`;
  const month = new Date().toISOString().slice(0, 7);
  for (const o of orgs) {
    const cap = accessFor(o.subscription as SubscriptionState).plan.costCapUsd;
    if (Number(o.cost) >= cap * plans.costAlertThreshold)
      await db()`insert into platform_alerts (key, message) values (${`tenant-80:${o.id}:${month}`}, ${`${o.name} has used $${Number(o.cost).toFixed(2)} of its $${cap} monthly cost cap.`}) on conflict (key) do nothing`;
  }
}
/** Emails platform alerts, such as a late job or a workspace near its cost cap, to the owner. */
export async function sendPlatformAlerts(): Promise<number> {
  const to = (optional("PLATFORM_ADMIN_EMAILS") ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  const alerts = await db()`select * from platform_alerts where sent_at is null order by id limit 50`;
  if (!alerts.length || !to.length) return 0;
  for (const address of to)
    await sendEmail({
      to: address,
      template: "platform_alert",
      subject: `Alugence: ${alerts.length} platform alert${alerts.length > 1 ? "s" : ""}`,
      dedupeKey: `platform:${alerts[alerts.length - 1].id}:${address}`,
      content: { heading: "Platform alerts", body: alerts.map((a) => p(esc(a.message))).join("") },
    });
  await db()`update platform_alerts set sent_at = now() where id = any(${alerts.map((a) => a.id)}::bigint[])`;
  return alerts.length;
}
