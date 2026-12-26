import { sign, verifySigned } from "@/lib/crypto";
import { db, json, type Row } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { messageOf, notFound, UserError } from "@/lib/errors";
import { addDays, date, isoDay } from "@/lib/format";
import { log } from "@/lib/log";
import { sendEmail } from "@/providers/email";
import { esc, h2, p, ul } from "@/providers/email/layout";
import { type Block, isWidget, type Widget } from "./blocks";
import { brandingFor, emailBrand } from "./branding";
import { assertCanTrack, audit, type Ctx, read, systemContext, write } from "./context";
import { blocksFor, TEMPLATES } from "./dashboards";
import { filterFrom } from "./measure";
import { rateLimit } from "./ratelimit";
import { liveProjects } from "./tracking";

export const CADENCES = { weekly: "Every Monday", monthly: "On the 1st of each month", manual: "Only when I send it" } as const;
export type Period = { from: string; to: string };
/** The last complete week (Monday to Sunday) or calendar month before `today`. */
export function lastPeriod(cadence: string, today = isoDay()): Period {
  if (cadence === "monthly") {
    const to = addDays(`${today.slice(0, 7)}-01`, -1);
    return { from: `${to.slice(0, 7)}-01`, to };
  }
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const to = addDays(today, -weekday - 1);
  return { from: addDays(to, -6), to };
}

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
export const MAX_RECIPIENTS = 25;
export function cleanEmails(list: string[]): string[] {
  const all = [...new Set(list.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const bad = all.find((e) => !EMAIL.test(e));
  if (bad) throw new UserError(`${bad.slice(0, 80)} does not look like an email address.`);
  if (all.length > MAX_RECIPIENTS) throw new UserError(`Send to ${MAX_RECIPIENTS} people at most. For more, share a link.`);
  return all;
}
export type ReportInput = {
  name: string;
  sections: string[];
  cadence: string;
  recipients: string[];
  intro: string;
  includeRevenue: boolean;
  attachPdf: boolean;
  enabled: boolean;
  filter: Record<string, string>;
};
const shape = (i: ReportInput) => {
  const sections = i.sections.filter((s) => isWidget(s) && s !== "text").slice(0, 14);
  if (!i.name.trim()) throw new UserError("Give the report a name.");
  if (!sections.length) throw new UserError("Choose at least one section.");
  if (!(i.cadence in CADENCES)) throw new UserError("Choose how often to send it.");
  const recipients = cleanEmails(i.recipients);
  if (i.cadence !== "manual" && i.enabled && !recipients.length) throw new UserError("Add at least one email address, or choose “Only when I send it”.");
  return {
    name: i.name.trim().slice(0, 80),
    sections,
    cadence: i.cadence,
    recipients,
    intro: i.intro.trim().slice(0, 1500) || null,
    include_revenue: i.includeRevenue,
    attach_pdf: i.attachPdf,
    enabled: i.enabled,
  };
};
export const reports = (ctx: Ctx) =>
  read(
    ctx,
    (
      tx,
    ) => tx`select r.*, r.last_sent_for::text as last_sent_for, (select json_build_object('id', x.id, 'from', x.period_from, 'to', x.period_to, 'at', x.created_at) from report_runs x where x.report_id = r.id order by x.created_at desc limit 1) as last_run
      from reports r where project_id = ${ctx.projectId} order by kind, created_at`,
  );
export async function report(ctx: Ctx, id: string): Promise<Row> {
  const [r] = await read(ctx, (tx) => tx`select * from reports where id = ${id} and project_id = ${ctx.projectId}`);
  if (!r) throw notFound("That report");
  return r;
}
export async function saveReport(ctx: Ctx, i: ReportInput, id?: string): Promise<string> {
  const row = shape(i);
  const [r] = await write(ctx, async (tx) => {
    if (id) return tx`update reports set ${tx({ ...row, filter: json(tx, i.filter) as never })} where id = ${id} and project_id = ${ctx.projectId} and kind = 'report' returning id`;
    const [{ n }] = await tx`select count(*)::int as n from reports where project_id = ${ctx.projectId}`;
    if (n >= 30) throw new UserError("You have 30 reports. Remove one first.");
    return tx`insert into reports ${tx({ ...row, filter: json(tx, i.filter) as never, organisation_id: ctx.organisationId, project_id: ctx.projectId, created_by: ctx.userId })} returning id`;
  });
  if (!r) throw notFound("That report");
  await audit(ctx, id ? "report.changed" : "report.created", row.name, { cadence: row.cadence, recipients: row.recipients.length });
  return r.id;
}
export async function removeReport(ctx: Ctx, id: string): Promise<void> {
  await write(ctx, (tx) => tx`delete from reports where id = ${id} and project_id = ${ctx.projectId} and kind = 'report'`);
  await audit(ctx, "report.removed", id);
}
export async function saveBrief(ctx: Ctx, recipients: string[], enabled: boolean): Promise<void> {
  const list = cleanEmails(recipients);
  if (enabled && !list.length) throw new UserError("Add at least one email address.");
  await write(
    ctx,
    (
      tx,
    ) => tx`insert into reports (organisation_id, project_id, name, sections, cadence, recipients, enabled, kind) values (${ctx.organisationId}, ${ctx.projectId}, 'Monday brief', '{}', 'weekly', ${list}, ${enabled}, 'brief')
      on conflict (project_id) where kind = 'brief' do update set recipients = excluded.recipients, enabled = excluded.enabled`,
  );
  await audit(ctx, "brief.changed", null, { recipients: list.length, enabled });
}

export const templateSections = (key: string): string[] => (TEMPLATES[key] ?? TEMPLATES.client).widgets.map((w) => w.key).filter((k) => k !== "text");

/** Works the report out once for a period and keeps it. Sending again, or opening it next year, shows the same numbers. */
export async function buildRun(ctx: Ctx, r: Row, period: Period, fresh = false): Promise<Row & { blocks: Block[] }> {
  const [old] = await db()`select *, period_from::text as from, period_to::text as to from report_runs where report_id = ${r.id} and period_from = ${period.from} and period_to = ${period.to}`;
  if (old && (!fresh || old.deliveries.length)) return old as never; // what was sent is kept as it was sent
  const { range: _, ...filter } = filterFrom({ ...(r.filter as Record<string, string>), ...period });
  const blocks = await blocksFor(
    ctx,
    filter,
    (r.sections as string[]).map((key) => ({ key }) as Widget),
    r.include_revenue,
  );
  const [run] =
    await db()`insert into report_runs (organisation_id, project_id, report_id, period_from, period_to, blocks) values (${ctx.organisationId}, ${ctx.projectId}, ${r.id}, ${period.from}, ${period.to}, ${json(db(), blocks)})
    on conflict (report_id, period_from, period_to) do update set blocks = excluded.blocks, created_at = now() returning *, period_from::text as from, period_to::text as to`;
  return run as never;
}
export const runs = (ctx: Ctx, reportId?: string, limit = 20) =>
  read(
    ctx,
    (
      tx,
    ) => tx`select x.id, x.report_id, x.period_from::text as from, x.period_to::text as to, x.created_at, x.deliveries, r.name from report_runs x join reports r on r.id = x.report_id where x.project_id = ${ctx.projectId}
      ${reportId ? tx`and x.report_id = ${reportId}` : tx``} order by x.created_at desc limit ${limit}`,
  );
export async function runById(ctx: Ctx, id: string): Promise<Row & { blocks: Block[] }> {
  const [x] = await read(
    ctx,
    (tx) =>
      tx`select x.*, x.period_from::text as from, x.period_to::text as to, r.name, r.intro from report_runs x join reports r on r.id = x.report_id where x.id = ${id} and x.project_id = ${ctx.projectId}`,
  );
  if (!x) throw notFound("That report");
  return x as never;
}
export async function pdfOf(ctx: Ctx, run: Row & { blocks: Block[] }, r: Pick<Row, "name" | "intro">): Promise<Buffer> {
  const look = await brandingFor(ctx);
  const { renderReport } = await import("@/providers/pdf/report");
  return renderReport({ title: look.cover ?? r.name, subject: ctx.project.name, period: { from: run.from, to: run.to }, intro: r.intro, blocks: run.blocks, look });
}
export const fileName = (project: string, name: string, to: string): string =>
  `${`${project} ${name} ${to}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}.pdf`;

// ---------- sending ----------
export const stopLink = (reportId: string, email: string): string => appUrl(`/unsubscribe?t=${encodeURIComponent(sign({ stop: reportId, email }, 400 * 86_400))}`);
export async function stopReport(t: string): Promise<string | null> {
  const v = verifySigned<{ stop: string; email: string }>(t);
  if (!v?.stop) return null;
  const [r] = await db()`update reports set recipients = array_remove(recipients, ${v.email}) where id = ${v.stop} returning name`;
  return r?.name ?? "that email";
}
export const footerFor = (id: string, email: string) => `You get this because someone on the team added you. <a href="${esc(stopLink(id, email))}">Stop these emails</a>`;

function emailBody(blocks: Block[]): string {
  const out: string[] = [];
  for (const b of blocks.slice(0, 5)) {
    if (b.body.type === "stats")
      out.push(h2(b.title), ul(b.body.items.map((i) => `<strong>${esc(i.label)}: ${esc(i.value)}</strong>${i.detail ? `. ${esc(i.detail)}` : ""}${i.evidence ? ` (${i.evidence})` : ""}`)));
    if (b.body.type === "list") out.push(h2(b.title), ul(b.body.items.slice(0, 5).map((i) => `${esc(i.text)}`)));
  }
  return out.join("");
}
/** `again` sends to everyone even if this period has gone out already, for “Send now”. */
export async function sendReport(ctx: Ctx, r: Row, period: Period, again = false): Promise<{ sent: number; failed: number; duplicate: number }> {
  const run = await buildRun(ctx, r, period, again);
  const look = await brandingFor(ctx);
  const attachments = r.attach_pdf ? [{ filename: fileName(ctx.project.name, r.name, period.to), content: (await pdfOf(ctx, run, r as never)).toString("base64") }] : undefined;
  const out = { sent: 0, failed: 0, duplicate: 0 };
  const deliveries: Row[] = [];
  for (const to of r.recipients as string[]) {
    const status = await sendEmail({
      to,
      subject: `${r.name}: ${ctx.project.name}, ${date(period.to)}`,
      template: "report",
      organisationId: ctx.organisationId,
      dedupeKey: `report:${r.id}:${period.from}:${period.to}:${to}${again ? `:${Date.now()}` : ""}`,
      fromName: look.sender,
      replyTo: look.replyTo ?? undefined,
      attachments,
      content: {
        heading: r.name,
        intro: `${esc(ctx.project.name)}, ${date(period.from)} to ${date(period.to)}.${r.attach_pdf ? " The full report is attached." : ""}`,
        body: (r.intro ? p(esc(r.intro)) : "") + emailBody(run.blocks),
        footer: footerFor(r.id, to),
        custom: emailBrand(ctx.projectId, look),
      },
    });
    if (status === "duplicate") out.duplicate++;
    else {
      status === "sent" ? out.sent++ : out.failed++;
      deliveries.push({ to, status, at: new Date().toISOString() });
    }
  }
  if (deliveries.length) await db()`update report_runs set deliveries = deliveries || ${json(db(), deliveries)} where id = ${run.id}`;
  return out;
}
export async function sendNow(ctx: Ctx, id: string): Promise<string> {
  assertCanTrack(ctx);
  const r = await report(ctx, id);
  if (!r.recipients.length) throw new UserError("Add at least one email address to this report first.");
  await write(ctx, async () => null);
  await rateLimit("report_send", ctx.projectId, 10, 86_400);
  const out = await sendReport(ctx, r, lastPeriod(r.cadence), true);
  await audit(ctx, "report.sent", r.name, out);
  if (!out.sent) throw new UserError("The email could not be sent. You can still download the PDF.");
  return `Sent to ${out.sent} ${out.sent === 1 ? "person" : "people"}.${out.failed ? ` ${out.failed} could not be sent.` : ""}`;
}

/** Runs every morning. A report goes out once for each finished week or month, even if a day was missed. */
export async function sendDue(today = isoDay(), only?: string[]): Promise<{ reports: number; briefs: number; failed: number }> {
  const live = only ?? (await liveProjects());
  const list =
    await db()`select r.*, r.last_sent_for::text as last_sent_for from reports r where r.enabled and r.cadence <> 'manual' and cardinality(r.recipients) > 0 and r.project_id = any(${live}::uuid[])`;
  const out = { reports: 0, briefs: 0, failed: 0 };
  for (const r of list) {
    const period = lastPeriod(r.cadence, today);
    if (r.last_sent_for && r.last_sent_for >= period.to) continue;
    // A new report starts with the next full period, not with a surprise email about last week.
    if (!r.last_sent_for && period.to < isoDay(r.created_at)) continue;
    try {
      const ctx = await systemContext(r.project_id);
      if (r.kind === "brief") {
        const { sendBrief } = await import("./brief");
        const sent = await sendBrief(ctx, r, period);
        out.briefs += sent.sent;
        if (sent.failed) throw new Error("Some emails were not sent");
      } else {
        const sent = await sendReport(ctx, r, period);
        out.reports++;
        // Tomorrow's run tries again. People who already have it are skipped.
        if (sent.failed) throw new Error("Some emails were not sent");
      }
      await db()`update reports set last_sent_for = ${period.to} where id = ${r.id}`;
    } catch (e) {
      out.failed++;
      log("error", "report.failed", { report: r.id, reason: messageOf(e) });
    }
  }
  return out;
}
