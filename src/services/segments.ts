import { z } from "zod";
import { integrations as config } from "@/lib/config";
import { headerKey, parseCsv, parseTable } from "@/lib/csv";
import { json, type Row, type Tx } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { EMPTY, type Metrics, metricsFor, type Rate, rate } from "@/lib/metrics";
import { findPersonalData, redact } from "@/lib/pii";
import { fold } from "@/lib/text";
import { askJson, systemPrompt, untrusted } from "@/providers/llm";
import { audit, type Ctx, read, write } from "./context";
import { breakdown, type Filter, summary } from "./measure";
import { addPrompts } from "./prompts";
import { withCredits } from "./quota";
import { facts, settings } from "./revenue";

const MIN = config.minSegmentPeople;
export const FIELDS = { category: "Product type", region: "Country", customer: "New or repeat", value: "Spend", segment: "Industry or group" } as const;
export type SegmentField = keyof typeof FIELDS;
/** One row per customer, from orders and leads. No name, email or address is ever read: the person is a one-way code. */
const people = (
  tx: Tx,
  ctx: Ctx,
  s: Awaited<ReturnType<typeof settings>>,
) => tx`(select person, sum(value)::float as spent, count(*)::int as orders, mode() within group (order by category) as category, mode() within group (order by region) as region, mode() within group (order by segment) as segment,
    ntile(4) over (order by sum(value)) as band, sum(margin)::float as margin from ${facts(tx, ctx, s, "order", "2000-01-01", "2100-01-01")} where person is not null and value is not null group by person) c`;
export type SegmentIdea = { field: SegmentField; value: string; name: string; people: number; revenue: number; orderValue: number };
/** Groups found in the customer's own orders. Any group under the minimum size is left out in the database itself. */
export async function findSegments(ctx: Ctx): Promise<SegmentIdea[]> {
  const s = await settings(ctx);
  const rows = await read(
    ctx,
    (tx) => tx`with c as (select * from ${people(tx, ctx, s)}), g as (
      select 'category' as field, category as value, * from c union all select 'region', region, * from c union all select 'segment', segment, * from c
      union all select 'customer', case when orders > 1 then 'repeat' else 'new' end, * from c union all select 'value', case when band = 4 then 'top' else 'rest' end, * from c)
    select field, value, count(*)::int as people, sum(spent)::float as revenue, (sum(spent) / sum(orders))::float as "orderValue" from g where value <> 'Not known' group by 1, 2 having count(*) >= ${MIN} order by 4 desc limit 60`,
  );
  const name = (r: Row) =>
    r.field === "customer"
      ? r.value === "repeat"
        ? "Repeat customers"
        : "One-time customers"
      : r.field === "value"
        ? r.value === "top"
          ? "Top quarter by spend"
          : "Other three quarters by spend"
        : r.value;
  return rows.map((r) => ({ ...(r as unknown as SegmentIdea), name: name(r) }));
}
export const listSegments = (ctx: Ctx) =>
  read(
    ctx,
    (
      tx,
    ) => tx`select s.*, (select count(*)::int from prompts p where p.segment_id = s.id and p.status = 'active') as prompts, (select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'description', x.description)) from personas x where x.segment_id = s.id) as personas
      from segments s where project_id = ${ctx.projectId} order by revenue desc nulls last, people desc`,
  );
export const listPersonas = (ctx: Ctx) => read(ctx, (tx) => tx`select * from personas where project_id = ${ctx.projectId} order by name`);
export async function addSegment(ctx: Ctx, field: SegmentField, value: string): Promise<string> {
  const idea = (await findSegments(ctx)).find((i) => i.field === field && i.value === value);
  if (!idea) throw new UserError(`A segment needs at least ${MIN} customers.`);
  const all = (await findSegments(ctx)).filter((i) => i.field === field).reduce((t, i) => t + i.revenue, 0);
  const [r] = await write(ctx, async (tx) => {
    const [same] = await tx`select id from segments where project_id = ${ctx.projectId} and source = 'orders' and definition @> ${json(tx, { field, value })}`;
    const row = { people: idea.people, revenue: idea.revenue, average_order_value: idea.orderValue, weight: all ? idea.revenue / all : 1 };
    return same
      ? tx`update segments set ${tx(row as never)} where id = ${same.id} returning id`
      : tx`insert into segments ${tx({ organisation_id: ctx.organisationId, project_id: ctx.projectId, name: idea.name.slice(0, 120), definition: json(tx, { field, value }), source: "orders", ...row } as never)} returning id`;
  });
  await audit(ctx, "segment.saved", idea.name);
  return r.id;
}
export async function removeSegment(ctx: Ctx, id: string): Promise<void> {
  const [r] = await write(ctx, (tx) => tx`delete from segments where project_id = ${ctx.projectId} and id = ${id} returning name`);
  if (r) await audit(ctx, "segment.removed", r.name);
}
/** Keeps saved segments in step with new orders. Runs after each sync. */
export async function refreshSegments(ctx: Ctx): Promise<void> {
  const saved = await read(ctx, (tx) => tx`select id, definition from segments where project_id = ${ctx.projectId} and source = 'orders'`);
  if (!saved.length) return;
  const ideas = await findSegments(ctx);
  await write(ctx, async (tx) => {
    for (const s of saved) {
      const i = ideas.find((x) => x.field === s.definition.field && x.value === s.definition.value);
      const all = ideas.filter((x) => x.field === s.definition.field).reduce((t, x) => t + x.revenue, 0);
      if (i) await tx`update segments set people = ${i.people}, revenue = ${i.revenue}, average_order_value = ${i.orderValue}, weight = ${all ? i.revenue / all : 1} where id = ${s.id}`;
    }
  });
}

const Persona = z.object({ name: z.string(), description: z.string(), voice: z.string(), questions: z.array(z.object({ text: z.string(), topic: z.string() })).max(20) });
const PERSONA = systemPrompt(
  "You describe one typical customer from group totals, for a marketing team. Use only the facts given. Do not invent an age, a gender, a job, a photo or a real person's name. The name is a short role such as 'Repeat bean buyer'. The description is two plain sentences. The voice is one or two sentences this customer would type before a question, in the first person, such as 'I buy coffee beans every month for a small office.' It must not name any brand. Then write questions this customer would type into an AI assistant before buying: natural, under 15 words, mostly without a brand name.",
);
/** A persona made from group totals only. Its questions wait as suggestions until someone accepts them. */
export async function makePersona(ctx: Ctx, segmentId: string): Promise<{ id: string; questions: number }> {
  const [s] = await read(ctx, (tx) => tx`select * from segments where project_id = ${ctx.projectId} and id = ${segmentId}`);
  if (!s) throw new UserError("Choose a segment.");
  if (s.people < MIN) throw new UserError(`A segment needs at least ${MIN} customers.`);
  const [products, { currency }] = [await topProducts(ctx, s), await settings(ctx)];
  const p = await withCredits(ctx, "prompt_ideas", () =>
    askJson(
      { ctx, feature: "persona" },
      {
        task: "persona",
        tier: "small",
        system: PERSONA,
        schema: Persona,
        input: `Business: ${ctx.project.name} (${ctx.project.industry ?? "industry not given"}).\nGroup: ${untrusted("segment", s.name)}\nCustomers in the group: ${s.people}.${s.average_order_value ? ` Average order: ${Math.round(s.average_order_value)} ${currency}.` : ""}\nThey mostly buy: ${untrusted("products", products.join(", ") || "not known")}\nWrite 10 questions.`,
      },
    ),
  );
  const [row] = await write(
    ctx,
    (tx) =>
      tx`insert into personas ${tx({ organisation_id: ctx.organisationId, project_id: ctx.projectId, name: p.name.slice(0, 80), description: p.description.slice(0, 600), voice: p.voice.slice(0, 300), segment_id: segmentId } as never)} returning id`,
  );
  const r = await addPrompts(
    ctx,
    p.questions.map((q) => ({ ...q, origin: "persona", personaId: row.id, segmentId })),
    "suggested",
  );
  return { id: row.id, questions: r.added.length };
}
async function topProducts(ctx: Ctx, s: Row): Promise<string[]> {
  if (s.source !== "orders") return [];
  const st = await settings(ctx);
  const { field, value } = s.definition as { field: SegmentField; value: string };
  return read(ctx, async (tx) => {
    const match = {
      category: tx`c.category = ${value}`,
      region: tx`c.region = ${value}`,
      segment: tx`c.segment = ${value}`,
      customer: value === "repeat" ? tx`c.orders > 1` : tx`c.orders = 1`,
      value: value === "top" ? tx`c.band = 4` : tx`c.band < 4`,
    }[field];
    const rows =
      await tx`with c as materialized (select person from ${people(tx, ctx, st)} where ${match}), o as materialized (select person, unnest(skus) as sku from ${facts(tx, ctx, st, "order", "2000-01-01", "2100-01-01")} where person is not null)
      select coalesce(p.title, o.sku) as name, count(distinct o.person)::int as n from o join c using (person) left join products p on p.project_id = ${ctx.projectId} and p.sku = o.sku group by 1 having count(distinct o.person) >= ${MIN} order by 2 desc limit 8`;
    return rows.map((r) => String(r.name));
  });
}
export type SegmentView = { id: string; name: string; weight: number; inside: number | null; outside: number | null; prompts: number };
/** "Visible in 62% of answers for your top segment, 18% elsewhere", plus one rate weighted by what each segment is worth. */
export async function segmentVisibility(ctx: Ctx, f: Filter): Promise<{ rows: SegmentView[]; weighted: number | null }> {
  const [split, segs] = await Promise.all([breakdown(ctx, f, "segment"), listSegments(ctx)]);
  const all = split.reduce((t, x) => ({ k: t.k + x.own.mentionRate.k, n: t.n + x.own.mentionRate.n }), { k: 0, n: 0 });
  const rows = segs.flatMap((s): SegmentView[] => {
    const r = split.find((x) => x.key === s.id)?.own.mentionRate;
    if (!r?.n) return [];
    return [{ id: s.id, name: s.name, weight: Number(s.revenue ?? 0), inside: r.value, outside: all.n > r.n ? (all.k - r.k) / (all.n - r.n) : null, prompts: s.prompts }];
  });
  const total = rows.reduce((t, r) => t + r.weight, 0);
  return { rows, weighted: total ? rows.reduce((t, r) => t + r.weight * (r.inside ?? 0), 0) / total : null };
}

// ---------- real customer questions ----------
export const QUESTION_SOURCES = {
  site_search: "On-site search",
  tickets: "Support tickets",
  reviews: "Reviews",
  transcripts: "Sales calls",
  search_console: "Google searches",
  ad_terms: "Google Ads searches",
} as const;
export type QuestionSource = keyof typeof QUESTION_SOURCES;
const ASKS = /^(who|what|which|where|when|why|how|can|could|do|does|did|is|are|will|would|should|best|cheapest|top)\b/i;
/** Takes the questions out of long text and drops everything else. Speaker names, greetings and personal details go before anything is stored. */
export function questionsIn(text: string, source: QuestionSource): string[] {
  const search = source === "site_search" || source === "search_console" || source === "ad_terms";
  const parts = search ? text.split(/\r?\n/) : text.split(/\r?\n|(?<=[.?!])\s+/);
  return parts.flatMap((p) => {
    const line = redact(p)
      .replace(/^\s*(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*)?(?:[\p{Lu}][\p{L}'-]+(?:\s[\p{Lu}][\p{L}'-]+)?|agent|customer|caller|speaker \d+)\s*:\s*/u, "")
      .replace(/^(?:hi|hello|hey|dear|thanks|thank you)\b[^,.!?]*[,.!]\s*/i, "")
      .replace(/,?\s+(?:thanks|please|cheers)\s*\??$/i, "?")
      .replace(/\s+/g, " ")
      .replace(/^["'\s•*-]+|["'\s]+$/g, "")
      .replace(/\?\?+$/, "?");
    const wordsN = line.split(" ").length;
    if (/\[(email|card|account|phone|id|address)\]/.test(line) || findPersonalData(line) || /\b(my|our|order|invoice|account|ticket) (number|no|ref|reference)\b|#\d{3,}|\d{5,}/i.test(line)) return [];
    if (search) return wordsN >= 2 && line.length <= 200 ? [line.toLowerCase()] : [];
    return line.endsWith("?") && ASKS.test(line) && wordsN >= 4 && wordsN <= 30 ? [line] : [];
  });
}
export async function importQuestions(ctx: Ctx, source: QuestionSource, text: string): Promise<{ found: number; saved: number }> {
  if (!QUESTION_SOURCES[source]) throw new UserError("Choose where these came from.");
  if (text.length > 10_000_000) throw new UserError("That file is over 10 MB. Split it and upload the parts.");
  const keys = (parseCsv(text.slice(0, 5000))[0] ?? []).map(headerKey);
  const col = ["question", "query", "search_term", "term", "message", "body", "text", "review", "comment", "description", "transcript", "subject"].find((k) => keys.includes(k));
  const counts = new Map<string, { text: string; times: number }>();
  const add = (t: string, n = 1) => {
    for (const q of questionsIn(t, source)) {
      const k = fold(q);
      const old = counts.get(k);
      if (old) old.times += n;
      else counts.set(k, { text: q, times: n });
    }
  };
  if (col) for (const r of parseTable(text)) add(r[col] ?? "", Math.max(1, Math.round(Number(r.count ?? r.searches ?? r.total ?? 1)) || 1));
  else add(text);
  const top = [...counts.values()].sort((a, b) => b.times - a.times).slice(0, config.maxQuestionsPerImport);
  if (!top.length) throw new UserError("We found no questions in that. Check you chose the right kind, and that the column is called question, message or text.");
  await saveQuestions(ctx, source, top);
  await audit(ctx, "questions.imported", `${top.length} from ${QUESTION_SOURCES[source].toLowerCase()}`);
  return { found: counts.size, saved: top.length };
}
const saveQuestions = (ctx: Ctx, source: QuestionSource, list: { text: string; times: number }[]) =>
  write(ctx, async (tx) => {
    for (let i = 0; i < list.length; i += 1000)
      await tx`insert into customer_questions ${tx(list.slice(i, i + 1000).map((q) => ({ organisation_id: ctx.organisationId, project_id: ctx.projectId, source, text: q.text, times: q.times })) as never)} on conflict (project_id, source, text) do update set times = excluded.times`;
  });
export const questionCounts = (ctx: Ctx) =>
  read(ctx, (tx) => tx`select source, count(*)::int as n, count(*) filter (where used)::int as used from customer_questions where project_id = ${ctx.projectId} group by 1`);
export const topQuestions = (ctx: Ctx, limit = 30) =>
  read(ctx, (tx) => tx`select id, source, text, times, used from customer_questions where project_id = ${ctx.projectId} order by times desc, text limit ${limit}`);
export const clearQuestions = async (ctx: Ctx, source: QuestionSource): Promise<void> => {
  await write(ctx, (tx) => tx`delete from customer_questions where project_id = ${ctx.projectId} and source = ${source}`);
  await audit(ctx, "questions.deleted", QUESTION_SOURCES[source]);
};
/** Pulls questions people typed into Google that the connected accounts already hold. */
export async function questionsFromSearch(ctx: Ctx): Promise<number> {
  const rows = await read(ctx, async (tx) => [
    ...(await tx`select 'search_console' as source, query as text, sum(impressions)::int as times from search_daily where project_id = ${ctx.projectId} and query <> '' and day > current_date - 90 group by 2 having sum(impressions) >= 10 order by 3 desc limit 3000`),
    ...(await tx`select 'ad_terms' as source, term as text, sum(impressions)::int as times from ad_terms where project_id = ${ctx.projectId} and month > current_date - 120 group by 2 having sum(impressions) >= 10 order by 3 desc limit 3000`),
  ]);
  let n = 0;
  for (const source of ["search_console", "ad_terms"] as const) {
    const list = rows
      .filter((r) => r.source === source && ASKS.test(r.text) && r.text.split(" ").length >= 4)
      .flatMap((r) => questionsIn(r.text, source).map((text) => ({ text, times: r.times as number })));
    if (list.length) await saveQuestions(ctx, source, [...new Map(list.map((q) => [q.text, q])).values()]);
    n += list.length;
  }
  return n;
}
const Turned = z.object({ prompts: z.array(z.object({ text: z.string(), topic: z.string(), from: z.array(z.number().int()) })).max(40) });
const TURN = systemPrompt(
  "You turn real customer questions into questions to track in AI assistants. Merge questions that mean the same. Write each as someone would ask before buying, under 15 words, keeping the customer's own words where you can. Skip questions about an existing order, account or complaint. Never include a person's name, contact details or an order number. Give a short topic, and the numbers of the questions each came from.",
);
export async function promptsFromQuestions(ctx: Ctx): Promise<number> {
  const rows = await read(ctx, (tx) => tx`select id, text, times from customer_questions where project_id = ${ctx.projectId} and not used order by times desc limit 120`);
  if (!rows.length) throw new UserError("Add some customer questions first.");
  const { prompts } = await withCredits(ctx, "prompt_ideas", () =>
    askJson(
      { ctx, feature: "questions" },
      {
        task: "question_prompts",
        tier: "small",
        system: TURN,
        schema: Turned,
        input: `Business: ${ctx.project.name}. Write up to 20.\n\n${untrusted("customer questions", rows.map((r, i) => `${i + 1}. ${r.text}`).join("\n"))}`,
      },
    ),
  );
  const { added } = await addPrompts(
    ctx,
    prompts.map((p) => ({ text: p.text, topic: p.topic, origin: "questions" })),
    "suggested",
  );
  await write(ctx, (tx) => tx`update customer_questions set used = true where project_id = ${ctx.projectId} and id = any(${rows.map((r) => r.id)}::uuid[])`);
  return added.length;
}

// ---------- what not to push ----------
export type Hold = { sku: string; title: string; why: "out_of_stock" | "loss_making" };
/** Products a recommendation must never tell anyone to promote. */
export const heldProducts = async (ctx: Ctx): Promise<Hold[]> =>
  (await read(
    ctx,
    (tx) => tx`select sku, title, case when availability = 'out of stock' or stock <= 0 then 'out_of_stock' else 'loss_making' end as why from products
      where project_id = ${ctx.projectId} and (availability = 'out of stock' or (stock <= 0 and availability is distinct from 'in stock') or cost >= price)`,
  )) as unknown as Hold[];
export const isHeld = (text: string, held: Hold[]): Hold | undefined => {
  const t = ` ${fold(text)} `;
  return held.find((h) => h.title.length > 4 && t.includes(` ${fold(h.title)} `));
};

// ---------- asking as a persona ----------
export async function savePersona(ctx: Ctx, i: { name: string; description: string; voice: string }, id?: string): Promise<string> {
  const row = { name: i.name.trim().slice(0, 80), description: i.description.trim().slice(0, 600) || i.voice.trim().slice(0, 600), voice: i.voice.replace(/\s+/g, " ").trim().slice(0, 300) };
  if (!row.name || row.voice.length < 10) throw new UserError("Give the persona a name, and say what they would tell an assistant first.");
  const personal = findPersonalData(`${row.name} ${row.description} ${row.voice}`);
  if (personal) throw new UserError(`This looks like it contains ${personal}. Describe a type of customer, not a real person.`);
  const [r] = await write(ctx, (tx) =>
    id
      ? tx`update personas set ${tx(row as never)} where id = ${id} and project_id = ${ctx.projectId} returning id`
      : tx`insert into personas ${tx({ ...row, organisation_id: ctx.organisationId, project_id: ctx.projectId } as never)} returning id`,
  );
  if (!r) throw new UserError("Choose a persona.");
  return r.id;
}
/** Asks the same questions again as this persona. Each copy counts as a prompt, and the plain one stays so the two can be compared. */
export async function askAs(ctx: Ctx, personaId: string, promptIds: string[]): Promise<{ added: number; duplicates: number }> {
  const [persona] = await read(ctx, (tx) => tx`select id from personas where id = ${personaId} and project_id = ${ctx.projectId}`);
  if (!persona) throw new UserError("Choose a persona.");
  const plain = await read(ctx, (tx) => tx`select * from prompts where project_id = ${ctx.projectId} and id = any(${promptIds}::uuid[]) and persona_id is null`);
  if (!plain.length) throw new UserError("Choose prompts that are not already asked by a persona.");
  const r = await addPrompts(
    ctx,
    plain.map((p) => ({
      text: p.text,
      country: p.country,
      language: p.language,
      topic: p.topic,
      tags: p.tags,
      engines: p.engines,
      frequency: p.frequency,
      intent: p.intent,
      funnel: p.funnel,
      demand: null,
      origin: "persona",
      personaId,
      basedOn: p.id,
    })) as never,
  );
  // The city is copied as stored. It has already been checked.
  await write(ctx, (tx) => tx`update prompts c set city = p.city from prompts p where c.based_on = p.id and c.id = any(${r.added}::uuid[]) and p.city is not null`);
  return { added: r.added.length, duplicates: r.duplicates };
}
export type PersonaResult = { id: string; name: string; prompts: number; own: Metrics; plain: Rate | null; leader: { name: string; rate: number | null } | null };
/** Results for each persona. "plain" is the same questions, asked by nobody in particular, over the same days. */
export async function personaResults(ctx: Ctx, f: Filter): Promise<PersonaResult[]> {
  const list = await listPersonas(ctx);
  return Promise.all(
    list.map(async (p) => {
      const s = await summary(ctx, { ...f, persona: p.id, compare: undefined });
      const [n] = await read(
        ctx,
        (
          tx,
        ) => tx`select (select count(*)::int from prompts where project_id = ${ctx.projectId} and persona_id = ${p.id} and status = 'active') as prompts, sum(d.mentions)::int as k, sum(d.valid_answers)::int as n
          from daily_metrics d join brands b on b.id = d.brand_id and b.kind = 'own' where d.project_id = ${ctx.projectId} and d.day between ${f.from} and ${f.to} ${f.engine ? tx`and d.engine = ${f.engine}` : tx``}
          and d.prompt_id in (select based_on from prompts where persona_id = ${p.id} and based_on is not null)`,
      );
      const rival = s.brands.filter((b) => b.brand.kind === "competitor").sort((a, b) => (b.now.mentionRate.value ?? 0) - (a.now.mentionRate.value ?? 0))[0];
      return {
        id: p.id,
        name: p.name,
        prompts: n.prompts,
        own: s.own?.now ?? metricsFor(EMPTY, { mentions: 0, positionWeight: 0 }),
        plain: n.n ? rate(n.k, n.n) : null,
        leader: rival ? { name: rival.brand.name, rate: rival.now.mentionRate.value } : null,
      };
    }),
  );
}
