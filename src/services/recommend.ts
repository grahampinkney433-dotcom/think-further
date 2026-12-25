import { asService, json, type Row } from "@/lib/db";
import { money } from "@/lib/format";
import { log } from "@/lib/log";
import { jobOf } from "@/lib/page-checks";
import { type Ctx, read, systemContext, write } from "./context";
import { type Filter, lastDays, type PromptRow, promptTable } from "./measure";
import { paidAndAi } from "./paid";
import { promptWorth, type Worth } from "./revenue";
import { heldProducts, isHeld } from "./segments";
import { issueGroups, latestAudit } from "./site";
import { citationGap } from "./sources";

export const AREAS = { site: "Your website", content: "Your content", earned: "Other websites", accuracy: "Wrong claims", commerce: "Products", paid: "Paid search" } as const;
export type Area = keyof typeof AREAS;
export type Evidence = { items: { label: string; value: string; href?: string }[]; prompts: string[]; url?: string };
export type Draft = {
  key: string;
  area: Area;
  title: string;
  why: string;
  how: string;
  evidence: Evidence;
  impact: number;
  confidence: number;
  effort: "low" | "medium" | "high";
  low?: number | null;
  high?: number | null;
  link?: string;
};
const EFFORT = { low: 1, medium: 1.6, high: 2.4 };
/** Priority is impact times confidence, divided by effort. All three are shown, so anyone can see why something is first. */
export const priorityOf = (d: Pick<Draft, "impact" | "confidence" | "effort">): number => Math.round(((d.impact * d.confidence) / EFFORT[d.effort]) * 1000) / 1000;
const pc = (v: number | null | undefined) => (v === null || v === undefined ? "not known" : `${Math.round(v * 100)}%`);
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Checks that a site builder setting usually fixes, against ones that need writing or a developer. */
const EASY = new Set(["noindex", "robots", "canonical", "sitemap", "language", "title", "description", "schema_valid", "date", "author"]);
const HARD = new Set(["no_js", "speed", "weight"]);

export async function draftRecommendations(ctx: Ctx): Promise<Draft[]> {
  const f: Filter = lastDays(28);
  const at = `/p/${ctx.projectId}`;
  const [prompts, worth, gap, issues, wrong, held, access, cited, ads] = await Promise.all([
    promptTable(ctx, f, { status: "active" }),
    promptWorth(ctx, f),
    citationGap(ctx, f, 30),
    issueGroups(ctx),
    read(ctx, (tx) => tx`select * from corrections where project_id = ${ctx.projectId} and status in ('open','sent') order by severity_score desc limit 20`),
    heldProducts(ctx),
    latestAudit(ctx, "access"),
    read(
      ctx,
      (tx) =>
        tx`select url, count(distinct answer_id)::int as n, array_agg(distinct prompt_id) as prompts from citations where project_id = ${ctx.projectId} and source_type = 'owned' and answered_on between ${f.from} and ${f.to} group by url order by 2 desc limit 200`,
    ),
    paidAndAi(ctx, f),
  ]);
  const out: Draft[] = [];
  const value = new Map<string, Worth>(worth.rows.map((w) => [w.id, w]));
  const top = Math.max(1, ...worth.rows.map((w) => w.win?.high ?? 0));
  const win = (ids: string[]) => {
    const spans = ids.flatMap((id) => value.get(id)?.win ?? []);
    return spans.length ? { low: spans.reduce((a, x) => a + x.low, 0), high: spans.reduce((a, x) => a + x.high, 0) } : null;
  };
  const link = (p: PromptRow) => `${at}/prompts/${p.id}`;

  // ---------- wrong claims ----------
  for (const c of wrong)
    out.push({
      key: `accuracy:${c.id}`,
      area: "accuracy",
      title: `Correct what AI says about your ${c.subject}`,
      why: `AI says “${c.wrong_claim}”. Your fact sheet says ${c.correct_value}. We saw this in ${s(c.answers, "answer")} in the last 4 weeks.`,
      how: c.source_confirmed
        ? `The wrong detail is on ${c.source_url}. Ask for that page to be corrected, and state the right fact clearly on your own site.`
        : "State the right fact clearly on your own site, near the top of the page about it. Then check the pages AI links to for old details.",
      evidence: {
        items: [
          { label: "Seen in", value: s(c.answers, "answer"), href: `${at}/actions?view=wrong#c-${c.id}` },
          { label: "How serious", value: c.severity },
          ...(c.source_url ? [{ label: c.source_confirmed ? "Found on" : "Most likely source", value: c.source_url, href: c.source_url }] : []),
        ],
        prompts: c.prompt_ids,
        url: c.source_url ?? undefined,
      },
      impact: Number(c.severity_score) / 100,
      confidence: c.source_confirmed ? 0.95 : 0.8,
      effort: "low",
      link: `${at}/actions?view=wrong#c-${c.id}`,
    });

  // ---------- website ----------
  const important = new Map(
    cited.map((c) => [
      String(c.url)
        .replace(/[?#].*$/, "")
        .replace(/\/$/, ""),
      c,
    ]),
  );
  const pages = Number((await latestAudit(ctx, "site"))?.summary?.pages ?? 0);
  const shut = ((access?.summary?.rows ?? []) as { bot: string; operator: string; purpose: string; result: string }[]).filter(
    (r) => ["search", "user"].includes(r.purpose) && ["robots", "blocked", "challenged"].includes(r.result),
  );
  for (const g of issues.filter((x) => !x.check_id.startsWith("bot:") && !(x.check_id === "robots" && shut.length))) {
    const linked = g.items.flatMap((i) => important.get(i.url.replace(/\/$/, "")) ?? []);
    const share = pages ? Math.min(1, g.pages / pages) : 0.2;
    const weight = { high: 0.8, medium: 0.45, low: 0.2 }[g.severity as "high"] ?? 0.2;
    if (g.severity === "low" && share < 0.5 && !linked.length) continue;
    out.push({
      key: `site:${g.check_id}`,
      area: g.check_id === "offer_match" || g.check_id === "price_shown" ? "commerce" : "site",
      title: jobOf(g.check_id, s(g.pages, "page"), g.message),
      why: `${g.items[0].found}${linked.length ? ` AI already links to ${s(linked.length, "of these pages", "of these pages")}, so mistakes here reach customers.` : ""}`,
      how: g.fix,
      evidence: {
        items: [{ label: "Pages", value: String(g.pages), href: `${at}/site#i-${g.check_id}` }, ...g.items.slice(0, 3).map((i) => ({ label: "Example", value: i.url, href: i.url }))],
        prompts: [...new Set(linked.flatMap((c) => c.prompts as string[]))].slice(0, 50),
        url: g.items[0].url,
      },
      impact: weight * (0.5 + 0.3 * share + (linked.length ? 0.2 : 0)),
      confidence: 0.75,
      effort: HARD.has(g.check_id) ? "high" : EASY.has(g.check_id) && g.pages <= 20 ? "low" : "medium",
      link: `${at}/site#i-${g.check_id}`,
    });
  }
  if (shut.length)
    out.push({
      key: "site:access",
      area: "site",
      title: `Let ${s(shut.length, "AI crawler")} read your site`,
      why: `${shut
        .slice(0, 4)
        .map((r) => r.bot)
        .join(", ")}${shut.length > 4 ? " and others" : ""} cannot open your home page. These crawlers fetch pages so assistants can link to them.`,
      how: shut.some((r) => r.result === "robots")
        ? "Change the rules in robots.txt, then run the crawler check again."
        : "Ask whoever runs your firewall or CDN to allow these crawlers by their published addresses, then run the check again.",
      evidence: { items: shut.slice(0, 6).map((r) => ({ label: r.operator, value: `${r.bot}: ${r.result === "robots" ? "robots.txt" : "firewall"}`, href: `${at}/site?view=access` })), prompts: [] },
      impact: shut.some((r) => ["OpenAI", "Google", "Microsoft", "Perplexity", "Anthropic"].includes(r.operator)) ? 0.95 : 0.4,
      confidence: 0.9,
      effort: "low",
      link: `${at}/site?view=access`,
    });

  // ---------- content ----------
  const own = new Set(cited.flatMap((c) => c.prompts as string[]));
  const weak = prompts.filter((p) => !p.branded && p.metrics && p.metrics.mentionRate.n >= 5 && (p.metrics.mentionRate.value ?? 0) < 0.5 && !isHeld(p.text, held));
  const byTopic = new Map<string, PromptRow[]>();
  for (const p of weak.filter((x) => !own.has(x.id))) byTopic.set(p.topic ?? "", [...(byTopic.get(p.topic ?? "") ?? []), p]);
  for (const [topic, list] of byTopic) {
    const best = list.sort((a, b) => b.opportunity.score - a.opportunity.score).slice(0, 8);
    const w = win(best.map((p) => p.id));
    const lead = best.find((p) => p.leader)?.leader;
    out.push({
      key: `content:new:${topic.toLowerCase() || "general"}`,
      area: "content",
      title: `Write a page that answers ${topic ? `“${topic}” questions` : `“${best[0].text}”`}`,
      why: `AI does not link to your site for ${s(best.length, "tracked question")} here, and names you in ${pc(best.reduce((a, p) => a + (p.metrics?.mentionRate.k ?? 0), 0) / best.reduce((a, p) => a + (p.metrics?.mentionRate.n ?? 0), 0))} of answers.${lead ? ` It names ${lead.name} in up to ${pc(lead.rate)}.` : ""}`,
      how: "Make a brief from these questions, write the page, and put the short answer first. Then record the change so we can test whether it worked.",
      evidence: { items: best.slice(0, 5).map((p) => ({ label: `You: ${pc(p.metrics?.mentionRate.value)}`, value: p.text, href: link(p) })), prompts: best.map((p) => p.id) },
      impact: Math.min(1, Math.max(best[0].opportunity.score / 100, (w?.high ?? 0) / (top * 3))),
      confidence: 0.55,
      effort: "high",
      low: w?.low,
      high: w?.high,
      link: `${at}/content/new?${new URLSearchParams([["kind", "brief"], ...best.map((p) => ["prompt", p.id])])}`,
    });
  }
  // Pages AI already links to without naming the brand need a clearer page, not a new one.
  for (const c of cited.slice(0, 40)) {
    const mine = weak.filter((p) => (c.prompts as string[]).includes(p.id));
    if (!mine.length) continue;
    const w = win(mine.map((p) => p.id));
    out.push({
      key: `content:improve:${c.url}`,
      area: "content",
      title: `Improve ${String(c.url).replace(/^https?:\/\/(www\.)?/, "")}`,
      why: `AI links to this page in ${s(c.n, "answer")}, but often does not name you for ${s(mine.length, "question")} it helps with.`,
      how: "Say who you are and what you offer in the first two sentences, answer each question under its own heading, and add exact facts.",
      evidence: {
        items: [{ label: "Page", value: c.url, href: c.url }, ...mine.slice(0, 4).map((p) => ({ label: `You: ${pc(p.metrics?.mentionRate.value)}`, value: p.text, href: link(p) }))],
        prompts: mine.map((p) => p.id),
        url: c.url,
      },
      impact: Math.min(1, Math.max(...mine.map((p) => p.opportunity.score / 100))) * 0.9,
      confidence: 0.65,
      effort: "medium",
      low: w?.low,
      high: w?.high,
      link: `${at}/content/new?${new URLSearchParams([["kind", "optimisation"], ["url", c.url], ...mine.slice(0, 8).map((p) => ["prompt", p.id])])}`,
    });
  }

  // ---------- other websites ----------
  const most = Math.max(1, ...gap.map((g) => g.answers));
  for (const g of gap.filter((x) => x.answers >= 2).slice(0, 8))
    out.push({
      key: `earned:${g.domain}`,
      area: "earned",
      title: `Get mentioned on ${g.domain}`,
      why: `AI linked to this website in ${s(g.answers, "answer")} that named ${g.rivals.slice(0, 3).join(", ") || "a competitor"} and not you.`,
      how:
        g.type === "ugc"
          ? "Join the conversation as yourself. Say who you work for, and only answer where you can help."
          : g.type === "reviews"
            ? "Claim your profile there, fill it in, and ask real customers to leave honest reviews."
            : "Contact the people who run it and offer something useful to their readers. Do not pay for a link.",
      evidence: {
        items: [
          { label: "Page", value: g.title || g.url, href: g.url },
          { label: "Answers", value: String(g.answers), href: `${at}/answers?domain=${encodeURIComponent(g.domain)}` },
        ],
        prompts: [],
        url: g.url,
      },
      impact: 0.3 + 0.5 * (g.answers / most),
      confidence: 0.5,
      effort: "medium",
      link: `${at}/actions?view=outreach`,
    });

  // ---------- paid search ----------
  const cover = ads.rows.filter((r) => r.group === "cover" && r.cost > 0).slice(0, 5);
  if (cover.length)
    out.push({
      key: "paid:cover",
      area: "paid",
      title: `Earn mentions for ${s(cover.length, "search")} you now pay for`,
      why: `You spent ${money(
        cover.reduce((a, r) => a + r.cost, 0),
        ads.currency,
      )} in 3 months on searches where AI rarely names you.`,
      how: "Write or improve a page for each of these. Keep the adverts running until AI names you there.",
      evidence: { items: cover.map((r) => ({ label: money(r.cost, ads.currency), value: r.term, href: `${at}/revenue?view=paid` })), prompts: cover.flatMap((r) => (r.prompt ? [r.prompt.id] : [])) },
      impact: 0.6,
      confidence: 0.6,
      effort: "medium",
      link: `${at}/revenue?view=paid`,
    });
  return out.filter((d) => !isHeld(`${d.title} ${d.how}`, held)).sort((a, b) => priorityOf(b) - priorityOf(a));
}

/** Refreshes the list. What a person planned or dismissed stays that way. Open items that no longer apply go away, and planned ones are marked done. */
export async function refreshRecommendations(ctx: Ctx): Promise<{ open: number }> {
  const list = (await draftRecommendations(ctx)).slice(0, 60);
  await asService(async (tx) => {
    for (const d of list)
      await tx`insert into recommendations (organisation_id, project_id, key, area, title, why, how, evidence, priority, impact, confidence, effort, value_low, value_high, link)
        values (${ctx.organisationId}, ${ctx.projectId}, ${d.key}, ${d.area}, ${d.title.slice(0, 200)}, ${d.why}, ${d.how}, ${json(tx, d.evidence)}, ${priorityOf(d)}, ${d.impact}, ${d.confidence}, ${d.effort}, ${d.low ?? null}, ${d.high ?? null}, ${d.link ?? null})
        on conflict (project_id, key) do update set title = excluded.title, why = excluded.why, how = excluded.how, evidence = excluded.evidence, priority = excluded.priority, impact = excluded.impact, confidence = excluded.confidence, effort = excluded.effort,
          value_low = excluded.value_low, value_high = excluded.value_high, link = excluded.link, updated_at = now(),
          status = case when recommendations.status = 'done' and recommendations.updated_at < now() - interval '28 days' then 'open' else recommendations.status end`;
    const keys = list.map((d) => d.key);
    await tx`delete from recommendations where project_id = ${ctx.projectId} and status = 'open' and not (key = any(${keys}))`;
    await tx`update recommendations set status = 'done', updated_at = now() where project_id = ${ctx.projectId} and status = 'planned' and not (key = any(${keys})) and not exists (select 1 from tasks t where t.recommendation_id = recommendations.id and t.status <> 'done')`;
  });
  return { open: list.length };
}
export const recommendations = (ctx: Ctx, status: "open" | "planned" | "done" | "dismissed" = "open", limit = 100): Promise<Row[]> =>
  read(ctx, (tx) => tx`select * from recommendations where project_id = ${ctx.projectId} and status = ${status} order by priority desc, title limit ${limit}`);
export const setRecommendation = (ctx: Ctx, id: string, status: "open" | "dismissed") =>
  write(ctx, (tx) => tx`update recommendations set status = ${status}, updated_at = now() where id = ${id} and project_id = ${ctx.projectId}`);
export async function refreshAll(projectId?: string): Promise<number> {
  const { liveProjects } = await import("./tracking");
  const ids = projectId ? [projectId] : await liveProjects();
  let n = 0;
  for (const id of ids) {
    try {
      await refreshRecommendations(await systemContext(id));
      n++;
    } catch (e) {
      log("error", "recommend.failed", { reason: (e as Error).message });
    }
  }
  return n;
}
