import type { Tone } from "@/components/ui";
import { engineName } from "@/lib/config";
import { percent, plural, shortDate } from "@/lib/format";
import { difference } from "@/lib/metrics";
import { claimCounts, corrections } from "./accuracy";
import { type Ctx, read } from "./context";
import { changes, type Lift } from "./lift";
import { annotations, before, breakdown, type Filter, METRIC_LABELS, summary } from "./measure";

/** The 95% range of the change does not include zero. */
const outside = (d: { low: number; high: number } | null | undefined): boolean => Boolean(d && (d.low > 0 || d.high < 0));
export type News = { label: string; tone: Tone; text: string; href: string; go: string };
/** Only what is outside normal variation, or a dated event. The same list feeds Home and the Monday brief. */
export async function whatChanged(ctx: Ctx, f: Filter): Promise<News[]> {
  const base = `/p/${ctx.projectId}`;
  const [now, engines, old, notes, wrong, tests, claims, fixed] = await Promise.all([
    summary(ctx, f),
    breakdown(ctx, f, "engine"),
    breakdown(ctx, before(f), "engine"),
    annotations(ctx, f),
    corrections(ctx),
    changes(ctx),
    claimCounts(ctx, f),
    read(ctx, (tx) => tx`select count(*)::int as n from audit_issues where project_id = ${ctx.projectId} and status = 'fixed' and fixed_at::date between ${f.from} and ${f.to}`),
  ]);
  const out: News[] = [];
  const own = now.own;
  if (own?.previous)
    for (const k of ["mentionRate", "citationRate", "recommendationRate"] as const) {
      const a = own.previous[k],
        b = own.now[k];
      const d = difference(b, a);
      if (!outside(d) || a.value === null || b.value === null) continue;
      const up = b.value > a.value;
      out.push({
        label: up ? "Up" : "Down",
        tone: up ? "good" : "bad",
        text: `${METRIC_LABELS[k]} went from ${percent(a.value)} to ${percent(b.value)}.`,
        href: `${base}/visibility?metric=${k}`,
        go: "See the chart",
      });
    }
  for (const e of engines) {
    const was = old.find((x) => x.key === e.key)?.own.mentionRate;
    const d = was ? difference(e.own.mentionRate, was) : null;
    if (!outside(d) || was?.value == null || e.own.mentionRate.value === null) continue;
    const up = e.own.mentionRate.value > was.value;
    out.push({
      label: up ? "Up" : "Down",
      tone: up ? "good" : "bad",
      text: `${engineName(e.key)} named you in ${percent(e.own.mentionRate.value)} of answers, ${up ? "up" : "down"} from ${percent(was.value)}.`,
      href: `${base}/visibility?engine=${e.key}`,
      go: "See this engine",
    });
  }
  for (const b of now.brands.filter((x) => x.brand.kind === "competitor" && x.previous)) {
    const d = b.previous && difference(b.now.mentionRate, b.previous.mentionRate);
    if (!outside(d) || !b.previous || b.now.mentionRate.value! <= b.previous.mentionRate.value!) continue;
    out.push({
      label: "Competitor",
      tone: "warn",
      text: `${b.brand.name} is named more often: ${percent(b.now.mentionRate.value)}, from ${percent(b.previous.mentionRate.value)}.`,
      href: `${base}/visibility?view=compare&rival=${b.brand.id}`,
      go: "Compare",
    });
  }
  const open = wrong.filter((c) => !["resolved", "dismissed"].includes(c.status) && c.last_seen >= f.from);
  if (open.length)
    out.push({
      label: "Wrong claims",
      tone: "bad",
      text: `AI is saying ${plural(open.length, "wrong thing")} about you, in ${plural(claims.wrong, "answer")}.`,
      href: `${base}/actions?view=wrong`,
      go: "Put it right",
    });
  for (const c of wrong.filter((x) => x.status === "resolved" && x.resolved_on >= f.from))
    out.push({ label: "Fixed", tone: "good", text: `AI stopped saying your ${c.subject} “${c.wrong_claim}”.`, href: `${base}/actions?view=wrong`, go: "See it" });
  for (const c of tests.filter((x) => (x.result as Lift | null)?.verdict !== undefined && x.measured_at && x.ends_on >= f.from)) {
    const r = c.result as Lift;
    out.push({
      label: "Test result",
      tone: r.verdict === "up" ? "good" : r.verdict === "down" ? "bad" : "neutral",
      text: `${c.title}: ${r.verdict === "up" ? "it worked" : r.verdict === "down" ? "it went down" : "no clear change"}.`,
      href: `${base}/actions?view=changes`,
      go: "See the test",
    });
  }
  if (fixed[0].n) out.push({ label: "Website", tone: "good", text: `${plural(fixed[0].n, "problem")} fixed on your site.`, href: `${base}/site?show=fixed`, go: "See them" });
  for (const n of notes.filter((x) => x.kind === "model_change"))
    out.push({ label: shortDate(n.day), tone: "neutral", text: `${n.engine ? `${engineName(n.engine)}: ` : ""}${n.text}.`, href: `${base}/visibility`, go: "See the chart" });
  return out.slice(0, 10);
}
