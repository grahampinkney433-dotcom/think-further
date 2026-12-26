import { z } from "zod";
import type { CreditAction } from "@/lib/config";
import { type ContentScore, commonTerms, type Question, scoreContent, type Term, unbackedFigures } from "@/lib/content-score";
import { json, type Row } from "@/lib/db";
import { cleanUrl } from "@/lib/domains";
import { appUrl } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { pool } from "@/lib/http";
import { safeFetch } from "@/lib/net";
import { readPage } from "@/lib/page";
import { findPersonalData } from "@/lib/pii";
import { clip } from "@/lib/text";
import { askJson, systemPrompt, untrusted } from "@/providers/llm";
import { bannedIn, brandKit, facts } from "./brandkit";
import { audit, type Ctx, read, write } from "./context";
import { withCredits } from "./quota";

export const KINDS = { brief: "Brief", article: "Article", optimisation: "Better version of a page", faq: "Questions and answers", summary: "Summary", comparison: "Comparison" } as const;
export type Kind = keyof typeof KINDS;
export const COST: Record<Kind, CreditAction> = {
  brief: "content_brief",
  article: "content_draft",
  optimisation: "content_draft",
  faq: "content_section",
  summary: "content_section",
  comparison: "content_draft",
};
export const STATUS = { draft: "Draft", review: "Ready for review", approved: "Approved", published: "Sent to your site" } as const;

// ---------- what the answers say ----------
export type Research = { terms: Term[]; questions: Question[]; pages: { url: string; title: string; n: number }[]; answers: number };
/** Topics, questions and pages, taken from stored answers to the chosen prompts. */
export async function research(ctx: Ctx, promptIds: string[]): Promise<Research> {
  return read(ctx, async (tx) => {
    const ids = promptIds.length ? promptIds : [];
    const prompts = await tx`select id, text from prompts where project_id = ${ctx.projectId} and id = any(${ids}::uuid[])`;
    const texts =
      await tx`select r.text from answers a join raw_answers r on r.id = a.raw_answer_id and r.answered_on = a.answered_on where a.project_id = ${ctx.projectId} and a.prompt_id = any(${ids}::uuid[]) and a.has_answer and a.answered_on > current_date - 45 order by a.answered_on desc limit 60`;
    const names = await tx`select name, aliases from brands where project_id = ${ctx.projectId}`;
    const fan =
      await tx`select query, sum(times)::int as n from fanout_queries where project_id = ${ctx.projectId} and prompt_id = any(${ids}::uuid[]) and seen_on > current_date - 60 group by query order by 2 desc limit 12`;
    const asked = await tx`select text from customer_questions where project_id = ${ctx.projectId} order by times desc limit 200`;
    const pages =
      await tx`select url, max(title) as title, count(distinct answer_id)::int as n from citations where project_id = ${ctx.projectId} and prompt_id = any(${ids}::uuid[]) and answered_on > current_date - 45 group by url order by 3 desc limit 8`;
    const topic = new Set(prompts.flatMap((p) => String(p.text).toLowerCase().split(/\W+/)).filter((w) => w.length > 4));
    const customers = asked
      .filter(
        (q) =>
          String(q.text)
            .toLowerCase()
            .split(/\W+/)
            .filter((w) => topic.has(w)).length >= 2,
      )
      .slice(0, 6);
    const questions: Question[] = [
      ...prompts.map((p) => ({ text: p.text, from: "prompt" as const })),
      ...fan.map((f) => ({ text: f.query, from: "search" as const })),
      ...customers.map((c) => ({ text: c.text, from: "customer" as const })),
    ];
    const unique = [
      ...new Map(
        questions
          .map((q): [string, Question] => [
            q.text
              .toLowerCase()
              .replace(/\b20\d\d\b|\breviews?\b/g, "")
              .replace(/\W+/g, " ")
              .trim(),
            q,
          ])
          .reverse(),
      ).values(),
    ]
      .reverse()
      .slice(0, 16);
    return {
      terms: commonTerms(
        texts.map((t) => t.text),
        names.flatMap((n) => [n.name, ...(n.aliases ?? [])]),
      ),
      questions: unique,
      pages: pages as never,
      answers: texts.length,
    };
  });
}
type Source = { url: string; title: string; text: string; headings: string[] };
async function readSource(url: string): Promise<Source | null> {
  const r = await safeFetch(url, { timeoutMs: 12_000 }).catch(() => null);
  if (r?.status !== 200) return null;
  const p = readPage(r.body, r.url);
  return { url: r.url, title: p.title, text: p.text, headings: p.headings.map((h) => `${"#".repeat(h.level)} ${h.text}`) };
}

// ---------- writing ----------
const Brief = z.object({
  title: z.string().min(3),
  reader: z.string(),
  angle: z.string(),
  answer: z.string(),
  sections: z
    .array(z.object({ heading: z.string(), covers: z.string(), points: z.array(z.string()) }))
    .min(2)
    .max(14),
  facts_needed: z.array(z.string()).max(15),
});
export type BriefData = z.infer<typeof Brief>;
const Text = z.object({ title: z.string().min(3), markdown: z.string().min(40), changes: z.array(z.string()).max(20) });
const Section = z.object({ markdown: z.string().min(10) });

const HOUSE = `Write Markdown. Start with the answer in one or two sentences. Give each section a clear heading. Keep paragraphs short. Use a list or table where it helps.
Only state facts about the company that are in "Our facts" or on our own page. When a useful fact is missing, write [ADD: what is needed] and never guess it.
Never invent reviews, customers, statistics, awards, prices, dates or sources. Do not say anything is "the best" without a source.`;
export async function voice(ctx: Ctx): Promise<{ system: string; input: string; sources: string[]; banned: string[] }> {
  const [kit, list] = await Promise.all([brandKit(ctx), facts(ctx)]);
  const claims = (kit?.approved_claims ?? []) as string[],
    banned = (kit?.banned_phrases ?? []) as string[];
  const sheet = list.map((f) => `- ${f.subject}: ${f.value}${f.source_url ? ` (${f.source_url})` : ""}`);
  return {
    system: [kit?.tone ? `Tone of voice: ${clip(kit.tone, 1000)}` : "", banned.length ? `Never use these words or phrases: ${banned.join("; ")}` : ""].filter(Boolean).join("\n"),
    input: `Company: ${ctx.project.name} (https://${ctx.project.domain}/)\nOur facts:\n${sheet.join("\n") || "- none given"}\nClaims we may make:\n${claims.map((c) => `- ${c}`).join("\n") || "- none given"}`,
    sources: [...sheet, ...claims],
    banned,
  };
}
const found = (r: Research) =>
  `Questions to answer:\n${r.questions.map((q) => `- ${q.text}`).join("\n")}\nTopics AI answers bring up:\n${r.terms.map((t) => `- ${t.term}`).join("\n") || "- none yet"}`;

export type NewContent = { kind: Kind; promptIds: string[]; url?: string; instructions?: string; title?: string; rivalIds?: string[] };
export async function createContent(ctx: Ctx, i: NewContent): Promise<string> {
  if (!(i.kind in KINDS)) throw new UserError("Choose what to write.");
  const personal = findPersonalData(i.instructions ?? "");
  if (personal) throw new UserError(`Please take out the ${personal} from your notes. We do not send personal details to the writing model.`);
  const url = i.url ? cleanUrl(i.url) : null;
  if (["optimisation", "summary"].includes(i.kind) && !url) throw new UserError("Enter the address of the page to work on.");
  if (!i.promptIds.length && !url) throw new UserError("Choose at least one prompt this should help with.");
  const made = await withCredits(ctx, COST[i.kind], () => generate(ctx, { ...i, url: url ?? undefined }));
  const [row] = await write(
    ctx,
    (tx) =>
      tx`insert into content_items ${tx({
        organisation_id: ctx.organisationId,
        project_id: ctx.projectId,
        kind: i.kind,
        title: made.title.slice(0, 200),
        target_url: url,
        prompt_ids: i.promptIds,
        instructions: i.instructions?.slice(0, 2000) ?? null,
        brief: json(tx, made.brief),
        body: made.body,
        created_by: ctx.userId,
        ...scored(made.body, made.brief, made.banned, made.sources, tx),
      } as never)} returning id`,
  );
  return row.id;
}
/** Kept with each piece, so the editor can score without asking again. */
export type Stored = { research: Research; brief: BriefData | null; changes: string[]; sources: string[]; sourceUrls: string[] };
type Made = { title: string; body: string; brief: Stored; banned: string[]; sources: string[] };
async function generate(ctx: Ctx, i: NewContent): Promise<Made> {
  const [r, v] = await Promise.all([research(ctx, i.promptIds), voice(ctx)]);
  const payer = { ctx, feature: `content_${i.kind}` };
  const own = i.url ? await readSource(i.url) : null;
  if (i.url && !own) throw new UserError("We could not open that page. Check the address and try again.");
  const notes = i.instructions ? `\nNotes from the team:\n${clip(i.instructions, 2000)}` : "";
  const page = own ? `\n${untrusted("our page", clip(`${own.title}\n${own.text}`, 24_000))}` : "";
  const base = `${v.input}\n\n${found(r)}${notes}${page}`;
  const sources = [...v.sources, i.instructions ?? "", own?.text ?? "", ...r.questions.map((q) => q.text)];
  const stored = (brief: BriefData | null, changes: string[] = [], urls: string[] = own ? [own.url] : [], more: string[] = []): Stored => ({
    research: r,
    brief,
    changes,
    sources: [...v.sources, i.instructions ?? "", ...more].filter(Boolean).slice(0, 60),
    sourceUrls: urls,
  });

  if (i.kind === "brief") {
    const read3 = (await pool(r.pages.slice(0, 3), 3, (p) => readSource(p.url))).filter((x): x is Source => x !== null);
    const cited = read3.map((s) => untrusted("page AI links to", `${s.title}\n${s.headings.slice(0, 25).join("\n")}`)).join("\n");
    const b = await askJson(payer, {
      task: "content_brief",
      tier: "strong",
      schema: Brief,
      system: systemPrompt(
        "You write content briefs. Each brief plans one page that answers the given questions better than the pages AI assistants link to now.",
        "Give each section a job, and list the points it must make. Put any fact the writer needs from the company, and that is missing, in facts_needed.",
        v.system,
      ),
      input: `${base}\n${cited}`,
    });
    return {
      title: b.title,
      body: briefText(b),
      brief: stored(
        b,
        [],
        read3.map((s) => s.url),
      ),
      banned: v.banned,
      sources,
    };
  }
  if (i.kind === "comparison") {
    const rivals = await read(
      ctx,
      (tx) =>
        tx`select name, domains from brands where project_id = ${ctx.projectId} and kind = 'competitor' and status = 'active' ${i.rivalIds?.length ? tx`and id = any(${i.rivalIds}::uuid[])` : tx``} order by name limit 4`,
    );
    if (!rivals.length) throw new UserError("Add a competitor first, so there is something to compare.");
    const pages = (
      await pool(
        rivals.filter((x) => x.domains[0]),
        3,
        async (x) => ({ name: x.name as string, page: await readSource(`https://${x.domains[0]}/`) }),
      )
    ).filter((x): x is { name: string; page: Source } => x.page !== null);
    if (!pages.length) throw new UserError("We could not read any competitor's website, so there is nothing safe to compare.");
    const t = await askJson(payer, {
      task: "content_comparison",
      tier: "strong",
      schema: Text,
      system: systemPrompt(
        "You write a fair comparison page for the company's own website.",
        HOUSE,
        `Use one table with the company and each competitor. State a competitor's fact only when it is on the page given for it, and link to that page. Write "Not stated" when you do not know. Say where a competitor may suit someone better. Say near the top that ${ctx.project.name} wrote this page.`,
        v.system,
      ),
      input: `${base}\n${pages.map((p) => untrusted(`${p.name} page`, `${p.page.url}\n${clip(p.page.text, 6000)}`)).join("\n")}`,
    });
    return {
      title: t.title,
      body: withTitle(t.title, t.markdown),
      brief: stored(
        null,
        t.changes,
        pages.map((p) => p.page.url),
        pages.map((p) => clip(p.page.text, 6000)),
      ),
      banned: v.banned,
      sources: [...sources, ...pages.map((p) => p.page.text)],
    };
  }
  const JOB = {
    article: "You write a complete article for the company's website that answers the questions given.",
    optimisation:
      "You improve one page of the company's website so people and AI assistants can find the answer quickly. Keep every true fact, price and promise as it is. Return the whole page, and list each change you made and why in changes.",
    faq: "You write a section of 5 to 8 questions and answers for the company's website. Use real questions from the list. Answer each in one to three sentences.",
    summary: "You write a short summary to go at the top of the page given: two or three sentences, then up to five key points. Use only what the page says.",
  }[i.kind];
  const t = await askJson(payer, { task: `content_${i.kind}`, tier: "strong", schema: Text, system: systemPrompt(JOB, HOUSE, v.system), input: base });
  return {
    title: t.title,
    body: i.kind === "article" || i.kind === "optimisation" ? withTitle(t.title, t.markdown) : t.markdown,
    brief: stored(null, t.changes, own ? [own.url] : [], own ? [clip(own.text, 24_000)] : []),
    banned: v.banned,
    sources,
  };
}
const withTitle = (title: string, md: string) => (/^\s*#\s/.test(md) ? md : `# ${title}\n\n${md}`);
const briefText = (b: BriefData) =>
  [
    `# ${b.title}`,
    `**Reader:** ${b.reader}`,
    `**Angle:** ${b.angle}`,
    `**The short answer:** ${b.answer}`,
    ...b.sections.map((s) => `## ${s.heading}\n\n${s.covers}\n\n${s.points.map((p) => `- ${p}`).join("\n")}`),
    b.facts_needed.length ? `## Facts we need from you\n\n${b.facts_needed.map((f) => `- ${f}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

/** Turns an approved brief into a full article. */
export async function draftFromBrief(ctx: Ctx, id: string): Promise<string> {
  const c = await contentItem(ctx, id);
  if (c.kind !== "brief") throw new UserError("Choose a brief first.");
  return createContent(ctx, { kind: "article", promptIds: c.prompt_ids, instructions: clip(`Follow this plan.\n${c.body}`, 2000) });
}

// ---------- checking ----------
export type Issue = { kind: "banned" | "figure" | "missing"; text: string };
export function issuesIn(body: string, banned: string[], sources: string[]): Issue[] {
  return [
    ...bannedIn(body, banned).map((text) => ({ kind: "banned" as const, text })),
    ...unbackedFigures(body, sources).map((text) => ({ kind: "figure" as const, text })),
    ...[...body.matchAll(/\[ADD:\s*([^\]]+)\]/g)].map((m) => ({ kind: "missing" as const, text: m[1].trim() })),
  ].slice(0, 40);
}
function scored(body: string, brief: Stored, banned: string[], sources: string[], tx: any) {
  const s: ContentScore = scoreContent({ body, terms: brief.research.terms, questions: brief.research.questions, banned });
  return { score: s.score, score_detail: json(tx, { parts: s.parts, words: s.words }), brand_issues: json(tx, issuesIn(body, banned, sources)) };
}
export const contentList = (ctx: Ctx, status?: string) =>
  read(
    ctx,
    (tx) =>
      tx`select id, kind, title, target_url, score, status, brand_issues, published, updated_at from content_items where project_id = ${ctx.projectId} ${status ? tx`and status = ${status}` : tx``} order by updated_at desc limit 200`,
  );
export async function contentItem(ctx: Ctx, id: string): Promise<Row> {
  const [c] = await read(
    ctx,
    (tx) => tx`select c.*, p.name as reviewer from content_items c left join profiles p on p.id = c.reviewed_by where c.id::text = ${id} and c.project_id = ${ctx.projectId}`,
  );
  if (!c) throw new UserError("That piece of content was not found.", 404);
  return c;
}
export async function saveContent(ctx: Ctx, id: string, i: { title: string; body: string }, note = "Saved"): Promise<{ score: number }> {
  const c = await contentItem(ctx, id);
  const kit = await brandKit(ctx);
  const b = c.brief as Stored;
  const s = await write(ctx, async (tx) => {
    const now = scored(i.body, b, kit?.banned_phrases ?? [], b.sources, tx);
    if (c.body !== i.body) await tx`insert into content_versions ${tx({ organisation_id: ctx.organisationId, project_id: ctx.projectId, content_id: id, body: c.body, note, created_by: ctx.userId })}`;
    // A change after approval needs a fresh look.
    const status = c.body !== i.body && c.status !== "draft" ? "draft" : c.status;
    await tx`update content_items set ${tx({ title: i.title.trim().slice(0, 200) || c.title, body: i.body.slice(0, 200_000), status, ...now } as never)}, updated_at = now() where id = ${id}`;
    await tx`delete from content_versions where content_id = ${id} and id not in (select id from content_versions where content_id = ${id} order by id desc limit 30)`;
    return now.score;
  });
  return { score: s };
}
export const versions = (ctx: Ctx, id: string) =>
  read(
    ctx,
    (tx) =>
      tx`select v.id, v.note, v.created_at, v.body, p.name as by from content_versions v left join profiles p on p.id = v.created_by where v.content_id::text = ${id} and v.project_id = ${ctx.projectId} order by v.id desc limit 30`,
  );
export async function restoreVersion(ctx: Ctx, id: string, version: string): Promise<void> {
  const v = (await versions(ctx, id)).find((x) => String(x.id) === version);
  if (!v) throw new UserError("That version was not found.", 404);
  const c = await contentItem(ctx, id);
  await saveContent(ctx, id, { title: c.title, body: v.body }, "Before going back to an earlier version");
}
export async function setContentStatus(ctx: Ctx, id: string, status: string): Promise<void> {
  const c = await contentItem(ctx, id);
  if (!["draft", "review", "approved"].includes(status)) throw new UserError("Choose a status.");
  const issues = c.brand_issues as Issue[];
  if (status === "approved" && issues.some((x) => x.kind !== "figure")) throw new UserError("Take out the phrases your brand never uses, and fill in the [ADD: …] parts, before you approve this.");
  await write(
    ctx,
    (tx) =>
      tx`update content_items set status = ${status}, reviewed_by = ${status === "approved" ? ctx.userId : null}, reviewed_at = ${status === "approved" ? tx`now()` : null}, updated_at = now() where id = ${id} and project_id = ${ctx.projectId}`,
  );
  if (status === c.status) return;
  await audit(ctx, { draft: "content.reopened", review: "content.sent_for_review", approved: "content.approved" }[status] as string, c.title);
  if (status === "approved") {
    const { fireEvent } = await import("./workflows");
    await fireEvent(ctx, "content_approved", `${id}:${Date.now()}`, { event: `Approved: ${c.title}`, detail: clip(c.body, 900), link: appUrl(`/p/${ctx.projectId}/content/${id}`) });
  }
}
export const removeContent = (ctx: Ctx, id: string) => write(ctx, (tx) => tx`delete from content_items where id = ${id} and project_id = ${ctx.projectId}`);

/** Writes one section again and leaves the rest alone. */
export async function rewriteSection(ctx: Ctx, id: string, heading: string, ask: string): Promise<void> {
  const c = await contentItem(ctx, id);
  const lines = String(c.body).split("\n");
  const at = lines.findIndex((l) => /^#{1,4}\s/.test(l) && l.replace(/^#+\s*/, "").trim() === heading.trim());
  if (at < 0) throw new UserError("That section was not found. Save your changes first.");
  const level = (lines[at].match(/^#+/) as RegExpMatchArray)[0].length;
  let end = lines.findIndex((l, n) => n > at && new RegExp(`^#{1,${level}}\\s`).test(l));
  // The title's section is only the opening, not the whole page.
  if (level === 1) end = lines.findIndex((l, n) => n > at && /^#{1,4}\s/.test(l));
  if (end < 0) end = lines.length;
  const v = await voice(ctx);
  const b = c.brief as Stored;
  const old = lines.slice(at + 1, end).join("\n");
  const { markdown } = await withCredits(ctx, "content_section", () =>
    askJson(
      { ctx, feature: "content_section" },
      {
        task: "content_section",
        tier: "strong",
        schema: Section,
        system: systemPrompt("You write one section of a page again. Return only the text under the heading, without the heading.", HOUSE, v.system),
        input: `${v.input}\n\n${found(b.research)}\n\nPage: ${c.title}\nSection heading: ${heading}\nWhat to change: ${clip(ask || "Make it clearer and more useful.", 500)}\n${untrusted("section now", old)}`,
      },
    ),
  );
  await saveContent(ctx, id, { title: c.title, body: [...lines.slice(0, at + 1), "", markdown.trim(), "", ...lines.slice(end)].join("\n") }, `Before “${clip(heading, 60)}” was written again`);
}
/** Prompts that would gain most from new content, best first. */
export const promptsToWriteFor = (ctx: Ctx) =>
  read(ctx, (tx) => tx`select id, text, topic from prompts where project_id = ${ctx.projectId} and status = 'active' order by topic nulls last, text limit 500`);
