/** The demo's dashboards, branding, reports and alerts. Made up here, and nothing is sent. */
import { db, json } from "../src/lib/db";
import { addDays, isoDay } from "../src/lib/format";
import { alertRules, findAlerts, saveRule } from "../src/services/alerts";
import { saveBranding } from "../src/services/branding";
import type { Ctx } from "../src/services/context";
import { createDashboard, saveView } from "../src/services/dashboards";
import { buildRun, lastPeriod, report, saveBrief, saveReport, templateSections } from "../src/services/reports";

export async function seedReport(ctx: Ctx): Promise<void> {
  const sql = db();
  const today = isoDay();
  await saveBranding(ctx, {
    primary: "#3B2417",
    accent: "#8A4B1F",
    headingFont: "Lora",
    bodyFont: "Source Sans 3",
    cover: "How AI sees Fernbrook Coffee",
    sender: "Fernbrook Coffee",
    replyTo: "hello@fernbrook.example",
    hidePoweredBy: false,
  });
  await createDashboard(ctx, "Monthly review", "client");
  await createDashboard(ctx, "Shop sales", "shop");
  await saveView(ctx, "Without our name, 90 days", "visibility", "range=90&branded=no");
  await saveBrief(ctx, ["team@fernbrook.example"], true);
  const id = await saveReport(ctx, {
    name: "Monthly AI visibility report",
    sections: templateSections("client"),
    cadence: "monthly",
    recipients: ["owner@fernbrook.example", "marketing@fernbrook.example"],
    intro: "Here is how AI assistants described us last month, and what we plan to do next.",
    includeRevenue: true,
    attachPdf: true,
    enabled: true,
    filter: {},
  });
  const r = await report(ctx, id);
  let day = today;
  for (let i = 0; i < 3; i++) {
    const period = lastPeriod("monthly", day);
    const run = await buildRun(ctx, r, period);
    await sql`update report_runs set deliveries = ${json(
      sql,
      r.recipients.map((to: string) => ({ to, status: "sent", at: `${addDays(period.to, 1)}T07:24:00Z` })),
    )} where id = ${run.id}`;
    if (!i) await sql`update reports set last_sent_for = ${period.to} where id = ${id}`;
    day = `${period.from.slice(0, 7)}-15`;
  }
  for (const kind of ["visibility_drop", "competitor_overtakes", "new_negative_claim", "lost_citation", "bot_blocked"])
    await saveRule(ctx, kind, { enabled: true, channels: ["email"], emails: ["team@fernbrook.example"], threshold: null });
  // Whatever really stands out in the made-up results.
  const found = await findAlerts(ctx, await alertRules(ctx), today);
  for (const [i, a] of found.slice(0, 6).entries())
    await sql`insert into alert_events ${sql({ organisation_id: ctx.organisationId, project_id: ctx.projectId, kind: a.kind, dedupe_key: `${ctx.projectId}:${a.key}`, title: a.title, detail: a.detail, link: a.link, read_at: i > 2 ? new Date() : null } as never)} on conflict do nothing`;
}
