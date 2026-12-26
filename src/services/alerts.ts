import { scoring } from "@/lib/config";
import { db, json, type Row } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { notFound, UserError } from "@/lib/errors";
import { addDays, isoDay, percent, plural } from "@/lib/format";
import { log } from "@/lib/log";
import { difference } from "@/lib/metrics";
import { clip } from "@/lib/text";
import { sendEmail } from "@/providers/email";
import { esc, p } from "@/providers/email/layout";
import { audit, type Ctx, read, systemContext, write } from "./context";
import { before, lastDays, summary } from "./measure";
import { cleanEmails } from "./reports";
import { liveProjects } from "./tracking";
import { deliver } from "./webhooks";

export type AlertKind = "visibility_drop" | "competitor_overtakes" | "new_negative_claim" | "lost_citation" | "bot_blocked";
export const ALERTS: Record<AlertKind, { name: string; help: string; threshold?: { label: string; default: number; min: number; max: number } }> = {
  visibility_drop: {
    name: "You are named less often",
    help: "Compares the last 7 days with the 7 before. Only fires when the fall is bigger than normal variation.",
    threshold: { label: "Points it must fall by", default: scoring.alerts.visibilityDropPoints, min: 1, max: 50 },
  },
  competitor_overtakes: { name: "A competitor passes you", help: "A competitor you led is now clearly named more often than you." },
  new_negative_claim: { name: "AI says something wrong about you", help: "A claim that does not match your fact sheet, seen for the first time." },
  lost_citation: {
    name: "AI stops linking to one of your pages",
    help: "A page of yours that answers linked to is no longer linked to at all.",
    threshold: { label: "Answers it must have been in", default: scoring.alerts.lostCitationAnswers, min: 2, max: 100 },
  },
  bot_blocked: { name: "Your site blocks an AI crawler", help: "Found by the access check or in your server logs." },
};
export type Found = { kind: AlertKind; key: string; title: string; detail: string; link: string };

export async function findAlerts(ctx: Ctx, rules: Row[], today = isoDay()): Promise<Found[]> {
  const on = new Map(rules.filter((r) => r.enabled).map((r) => [r.kind as AlertKind, r]));
  const limit = (k: AlertKind) => Number(on.get(k)?.threshold ?? ALERTS[k].threshold?.default ?? 0);
  const base = `/p/${ctx.projectId}`;
  const out: Found[] = [];
  const f = lastDays(7, addDays(today, -1));
  if (on.has("visibility_drop") || on.has("competitor_overtakes")) {
    const s = await summary(ctx, f);
    const now = s.own?.now.mentionRate,
      was = s.own?.previous?.mentionRate;
    // A part-filled earlier week would make any later week look like a change.
    const [{ days }] = await read(
      ctx,
      (tx) => tx`select count(distinct day)::int as days from daily_metrics where project_id = ${ctx.projectId} and day between ${before(f).from} and ${before(f).to}`,
    );
    if (now && was && now.value !== null && was.value !== null && days >= 5) {
      const d = difference(now, was);
      // One fall is one alert, not one a day until it leaves the window.
      const [told] = await read(ctx, (tx) => tx`select 1 from alert_events where project_id = ${ctx.projectId} and kind = 'visibility_drop' and created_at > ${today}::date - 7`);
      if (on.has("visibility_drop") && !told && d && d.high < 0 && -d.value * 100 >= limit("visibility_drop"))
        out.push({
          kind: "visibility_drop",
          key: f.to,
          title: `AI is naming you less often: ${percent(now.value)}, down from ${percent(was.value)}`,
          detail: `In the last 7 days you were named in ${now.k} of ${now.n} answers. In the 7 days before it was ${was.k} of ${was.n}. This is more than normal variation.`,
          link: `${base}/visibility?range=7`,
        });
      if (on.has("competitor_overtakes"))
        for (const b of s.brands.filter((x) => x.brand.kind === "competitor" && x.previous)) {
          const gap = difference(b.now.mentionRate, now);
          if (!gap || gap.low <= 0 || (b.previous?.mentionRate.value ?? 1) > was.value) continue;
          out.push({
            kind: "competitor_overtakes",
            key: `${b.brand.id}:${f.to.slice(0, 7)}`,
            title: `${b.brand.name} is now named more often than you`,
            detail: `In the last 7 days, ${b.brand.name} was named in ${percent(b.now.mentionRate.value)} of answers and you in ${percent(now.value)}. The week before you were level or ahead.`,
            link: `${base}/visibility?view=compare&rival=${b.brand.id}`,
          });
        }
    }
  }
  if (on.has("new_negative_claim"))
    for (const c of await read(
      ctx,
      (tx) =>
        tx`select id, subject, wrong_claim, correct_value, severity, answers from corrections where project_id = ${ctx.projectId} and status = 'open' and created_at > now() - interval '3 days' and severity <> 'low' order by severity_score desc limit 10`,
    ))
      out.push({
        kind: "new_negative_claim",
        key: c.id,
        title: `AI is getting your ${c.subject} wrong`,
        detail: `It says “${clip(c.wrong_claim, 160)}”. Your fact sheet says “${clip(c.correct_value, 160)}”. Seen in ${plural(c.answers, "answer")}.`,
        link: `${base}/actions?view=wrong`,
      });
  if (on.has("lost_citation"))
    for (const c of await read(
      ctx,
      (tx) => tx`select c.url, count(distinct c.answer_id) filter (where c.answered_on < ${f.from})::int as was from citations c join brands b on b.id = c.brand_id and b.kind = 'own'
        where c.project_id = ${ctx.projectId} and c.answered_on between ${before(f).from} and ${f.to}
          and exists (select 1 from daily_metrics d where d.project_id = c.project_id and d.day between ${f.from} and ${f.to} and d.valid_answers > 0)
        group by 1 having count(*) filter (where c.answered_on >= ${f.from}) = 0 and count(distinct c.answer_id) >= ${limit("lost_citation")} order by 2 desc limit 5`,
    ))
      out.push({
        kind: "lost_citation",
        key: `${c.url}:${f.to.slice(0, 7)}`,
        title: "AI has stopped linking to one of your pages",
        detail: `${c.url} was linked in ${plural(c.was, "answer")} the week before, and in none in the last 7 days.`,
        link: `${base}/sources?level=url`,
      });
  if (on.has("bot_blocked"))
    for (const b of await read(
      ctx,
      (tx) =>
        tx`select id, message, found from audit_issues where project_id = ${ctx.projectId} and check_id like 'bot:%' and status = 'open' and greatest(checked_at, last_seen) > now() - interval '3 days' limit 10`,
    ))
      out.push({
        kind: "bot_blocked",
        key: `${b.id}:${today.slice(0, 7)}`,
        title: "Your site is blocking an AI crawler",
        detail: `${b.message.replace(/\.$/, "")}.${b.found ? ` ${clip(b.found, 200)}` : ""}`,
        link: `${base}/site?view=access`,
      });
  return out;
}

export async function checkProject(projectId: string, today = isoDay()): Promise<number> {
  const ctx = await systemContext(projectId);
  const rules = await db()`select * from alert_rules where project_id = ${projectId} and enabled`;
  if (!rules.length) return 0;
  let made = 0;
  for (const a of await findAlerts(ctx, rules, today)) {
    const [event] =
      await db()`insert into alert_events (organisation_id, project_id, kind, dedupe_key, title, detail, link) values (${ctx.organisationId}, ${projectId}, ${a.kind}, ${`${projectId}:${a.kind}:${a.key}`}, ${a.title}, ${a.detail}, ${a.link})
      on conflict (dedupe_key) do nothing returning *`;
    if (!event) continue;
    made++;
    await send(ctx, rules.find((r) => r.kind === a.kind) as Row, event);
    const { fireEvent } = await import("./workflows");
    await fireEvent(ctx, `alert:${a.kind}`, event.id, { event: a.title, detail: a.detail, link: appUrl(a.link) });
  }
  return made;
}
async function send(ctx: Ctx, rule: Row, e: Row): Promise<void> {
  const url = appUrl(e.link);
  const done: Row[] = [];
  if (rule.channels.includes("email"))
    for (const to of rule.emails as string[])
      done.push({
        to,
        by: "email",
        ok:
          (await sendEmail({
            to,
            subject: `${ctx.project.name}: ${e.title}`,
            template: "alert",
            organisationId: ctx.organisationId,
            dedupeKey: `alert:${e.id}:${to}`,
            content: {
              heading: e.title,
              body: p(esc(e.detail)),
              button: { label: "See the details", url },
              footer: `You get this because alerts are on for ${esc(ctx.project.name)}. <a href="${esc(appUrl(`/p/${ctx.projectId}/reports?view=alerts`))}">Change your alerts</a>`,
            },
          })) === "sent",
      });
  const kinds = ["slack", "webhook"].filter((k) => rule.channels.includes(k));
  if (kinds.length)
    for (const x of await db()`select * from webhook_endpoints where organisation_id = ${ctx.organisationId} and disabled_at is null and kind = any(${kinds})`)
      done.push({
        to: x.url_hint,
        by: x.kind,
        ok: (
          await deliver(x, {
            type: `alert.${e.kind}`,
            title: `${ctx.project.name}: ${e.title}`,
            detail: e.detail,
            link: url,
            data: { id: e.id, kind: e.kind, project_id: ctx.projectId, project: ctx.project.name },
          })
        ).ok,
      });
  await db()`update alert_events set deliveries = ${json(db(), done)} where id = ${e.id}`;
}
export async function checkAll(projectId?: string, today = isoDay()): Promise<{ alerts: number }> {
  let alerts = 0;
  for (const id of projectId ? [projectId] : await liveProjects())
    try {
      alerts += await checkProject(id, today);
    } catch (e) {
      log("error", "alerts.failed", { reason: (e as Error).message });
    }
  return { alerts };
}

export const alertRules = (ctx: Ctx) => read(ctx, (tx) => tx`select * from alert_rules where project_id = ${ctx.projectId}`);
export async function saveRule(ctx: Ctx, kind: string, i: { enabled: boolean; channels: string[]; emails: string[]; threshold: number | null }): Promise<void> {
  if (!(kind in ALERTS)) throw notFound("That alert");
  const def = ALERTS[kind as AlertKind].threshold;
  if (def && i.threshold !== null && (i.threshold < def.min || i.threshold > def.max)) throw new UserError(`Choose a number between ${def.min} and ${def.max}.`);
  const channels = i.channels.filter((c) => ["email", "slack", "webhook"].includes(c));
  const emails = cleanEmails(i.emails);
  if (i.enabled && !channels.length) throw new UserError("Choose at least one way to be told, or switch the alert off.");
  if (i.enabled && channels.includes("email") && !emails.length) throw new UserError("Add an email address for this alert.");
  await write(
    ctx,
    (
      tx,
    ) => tx`insert into alert_rules (organisation_id, project_id, kind, enabled, channels, emails, threshold) values (${ctx.organisationId}, ${ctx.projectId}, ${kind}, ${i.enabled}, ${channels}, ${emails}, ${def ? i.threshold : null})
      on conflict (project_id, kind) do update set enabled = excluded.enabled, channels = excluded.channels, emails = excluded.emails, threshold = excluded.threshold`,
  );
  await audit(ctx, "alert.changed", kind, { enabled: i.enabled, channels });
}
export const alertEvents = (ctx: Ctx, limit = 50) => read(ctx, (tx) => tx`select * from alert_events where project_id = ${ctx.projectId} order by created_at desc limit ${limit}`);
export const unread = async (ctx: Ctx): Promise<number> => (await read(ctx, (tx) => tx`select count(*)::int as n from alert_events where project_id = ${ctx.projectId} and read_at is null`))[0].n;
export const markRead = (ctx: Ctx) => write(ctx, (tx) => tx`update alert_events set read_at = now() where project_id = ${ctx.projectId} and read_at is null`);
