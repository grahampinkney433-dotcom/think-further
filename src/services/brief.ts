import type { Row } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { date, money, percent, shortDate } from "@/lib/format";
import { sendEmail } from "@/providers/email";
import { esc, h2, p, ul } from "@/providers/email/layout";
import type { Ctx } from "./context";
import { type Filter, summary } from "./measure";
import { type News, whatChanged } from "./news";
import { recommendations } from "./recommend";
import { footerFor, type Period } from "./reports";
import { headline, overview, promptWorth } from "./revenue";

export type Brief = { heading: string; opening: string; changed: Pick<News, "text" | "href">[]; worth: string[]; jobs: { title: string; why: string; link: string | null }[] };
/** One page a busy owner can read in a minute: what changed, what it is worth, and three jobs. */
export async function brief(ctx: Ctx, period: Period): Promise<Brief> {
  const f: Filter = period;
  const month: Filter = { from: new Date(Date.parse(`${period.to}T12:00:00Z`) - 27 * 86_400_000).toISOString().slice(0, 10), to: period.to };
  const [s, news, o, jobs, w] = await Promise.all([summary(ctx, f), whatChanged(ctx, f), overview(ctx, f), recommendations(ctx, "open", 3), promptWorth(ctx, month)]);
  const own = s.own;
  const rate = own?.now.mentionRate.value ?? null;
  const top = s.brands.find((b) => b.brand.kind === "competitor");
  const h = headline(o);
  const worth: string[] = [];
  if (h && h.observed > 0) worth.push(`We could trace ${money(h.observed, h.currency)} of last week's sales to AI assistants, ${percent(h.share, 1)} of the total. (Observed: the least it could be.)`);
  if (o.orders.declared.n > 0) worth.push(`Customers worth ${money(o.orders.declared.value, o.currency)} told you they found you through AI. (Declared. Some are also counted above.)`);
  if (!h && o.leads.observed.n > 0) worth.push(`${o.leads.observed.n} ${o.leads.observed.n === 1 ? "enquiry" : "enquiries"} came from AI assistants. (Observed)`);
  if (w.total && w.total.high >= 1)
    worth.push(
      `Being named more often could add roughly ${money(Math.round(w.total.low), w.assumed.currency)} to ${money(Math.round(w.total.high), w.assumed.currency)} a month. (Estimated: a rough range, not a promise.)`,
    );
  return {
    heading: `${ctx.project.name}: your week in AI`,
    opening:
      rate === null
        ? "There were not enough answers last week to give you a number."
        : `AI assistants named you in ${percent(rate)} of the ${own?.now.validAnswers} answers we checked last week.${top ? ` ${top.brand.name}, the competitor named most, was in ${percent(top.now.mentionRate.value)}.` : ""}`,
    changed: news.slice(0, 5),
    worth,
    jobs: jobs.map((j) => ({ title: j.title, why: j.why, link: j.link })),
  };
}
const a = (href: string, text: string) => `<a href="${esc(appUrl(href))}">${esc(text)}</a>`;
export function briefHtml(b: Brief): string {
  return [
    p(esc(b.opening)),
    h2("What changed"),
    b.changed.length ? ul(b.changed.map((n) => a(n.href, n.text))) : p("Nothing moved more than normal variation. A quiet week is fine."),
    ...(b.worth.length ? [h2("What it is worth"), ul(b.worth.map(esc))] : []),
    h2(b.jobs.length === 1 ? "One job for this week" : "Jobs for this week"),
    b.jobs.length ? ul(b.jobs.map((j) => `<strong>${j.link ? a(j.link, j.title) : esc(j.title)}</strong><br>${esc(j.why)}`)) : p("Nothing urgent. Enjoy it."),
  ].join("");
}
export async function sendBrief(ctx: Ctx, r: Row, period: Period): Promise<{ sent: number; failed: number }> {
  const b = await brief(ctx, period);
  const out = { sent: 0, failed: 0 };
  for (const to of r.recipients as string[]) {
    const status = await sendEmail({
      to,
      subject: `Monday brief: ${ctx.project.name}, ${shortDate(period.from)} to ${shortDate(period.to)}`,
      template: "monday_brief",
      organisationId: ctx.organisationId,
      dedupeKey: `brief:${ctx.projectId}:${period.to}:${to}`,
      content: {
        heading: b.heading,
        intro: `${date(period.from)} to ${date(period.to)}`,
        body: briefHtml(b),
        button: { label: "Open Alugence", url: appUrl(`/p/${ctx.projectId}`) },
        footer: footerFor(r.id, to),
      },
    });
    if (status === "sent") out.sent++;
    else if (status !== "duplicate") out.failed++;
  }
  return out;
}
