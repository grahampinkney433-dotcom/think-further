/** Builds the labelled demo workspace. Everything in it is made up and generated here: no outside service is called and nothing is queued. */
import { existsSync } from "node:fs";
import { type Channel, classifyVisit, pathOf } from "../src/lib/attribution";
import { classifyPrompt } from "../src/lib/classify";
import { ENGINES } from "../src/lib/config";
import { asService, closeDb, db, json } from "../src/lib/db";
import { addDays, isoDay } from "../src/lib/format";
import { pool } from "../src/lib/http";
import { plainText } from "../src/lib/text";
import type { LeadIn, ReferralIn } from "../src/providers/integrations/types";
import { analyseRuns, applyJudgement, brandsOf, JudgeSchema, relinkProducts, rollup } from "../src/services/analysis";
import { systemContext } from "../src/services/context";
import { saveBatch } from "../src/services/integrations";
import { addSegment } from "../src/services/segments";
import { TASKS } from "../tests/mocks/llm";
import { AD_TERMS, ordersBetween, searchesOn, sessionsFor } from "../tests/mocks/money";
import { makeAnswer, rng, WORLD } from "../tests/mocks/world";
import { seedAct } from "./seed-demo-act";
import { DEMO_PERSONA, seedMore } from "./seed-demo-more";
import { seedReport } from "./seed-demo-report";

if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
const DAYS = Number(process.env.DEMO_DAYS ?? 120);
const sql = db();
const today = isoDay();

await sql`delete from organisations where is_demo`;
await asService(async (tx) => {
  await tx`set local app.retention = 'on'`;
  await tx`delete from raw_answers where share_key like 'demo:%'`;
});
const [org] = await sql`insert into organisations (name, is_demo) values ('Demo workspace', true) returning id`;
const [project] = await sql`insert into projects (organisation_id, name, domain, industry) values (${org.id}, ${WORLD.brand.name}, ${WORLD.brand.domain}, 'Speciality coffee') returning id`;
const at = { organisation_id: org.id as string, project_id: project.id as string };
await sql`insert into brands ${sql([{ ...at, kind: "own", name: WORLD.brand.name, domains: [WORLD.brand.domain], aliases: WORLD.brand.aliases }, ...WORLD.competitors.map((c) => ({ ...at, kind: "competitor", name: c.name, domains: [c.domain], aliases: [] as string[] }))])}`;
const brands = await brandsOf(project.id);
const more = [
  "best coffee beans for a cafetiere",
  "coffee subscription that lets you pause",
  "which uk roaster has the freshest beans",
  "is old quay roasters worth it",
  "best office coffee delivery uk",
  "single origin vs blend for espresso",
  "best coffee beans under £10",
  "how to choose a coffee subscription",
  "where can I get coffee in leeds",
  "best ground coffee for a moka pot",
];
const topic = (t: string) => (/subscription/.test(t) ? "Subscriptions" : /espresso|decaf|filter|ground|blend|cafetiere/.test(t) ? "Beans" : "Buying coffee");
const texts = [...WORLD.prompts, ...more];
const prompts =
  await sql`insert into prompts ${sql(texts.map((text, i) => ({ ...at, text, country: "GB", topic: topic(text), demand: [2400, 880, 1300, 90, 720, 1900, 40, 320, 590, 480][i % 10], demand_source: "demo", commercial_value: /buy|best|subscription/.test(text) ? 0.8 : 0.4, tags: i % 4 ? [] : ["priority"], ...classifyPrompt(text, brands), created_at: new Date(Date.now() - DAYS * 86_400_000) })))} returning id, text, topic, null::text as voice`;
// Three of the same questions, asked as one kind of customer.
const [office] = await sql`insert into personas ${sql({ ...at, ...DEMO_PERSONA })} returning id`;
const plain = prompts.filter((p) => /subscription in the uk|office|under £10/.test(p.text));
prompts.push(
  ...(await sql`insert into prompts (organisation_id, project_id, text, country, topic, intent, funnel, branded, commercial_value, persona_id, based_on, origin, created_at)
    select organisation_id, project_id, text, country, topic, intent, funnel, branded, commercial_value, ${office.id}, id, 'persona', created_at from prompts where id = any(${plain.map((p) => p.id)}::uuid[]) returning id, text, topic, ${DEMO_PERSONA.voice}::text as voice`),
);
await sql`select app.ensure_partitions(${Math.ceil(DAYS / 28) + 1}, 2)`;

const core = ENGINES.filter((e) => e.core).map((e) => e.id);
// The demo shows one change that worked: a new subscriptions page.
const CHANGED = addDays(today, -45);
let answers = 0;
const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i - DAYS + 1));
await pool(days, 4, async (day) => {
  const i = days.indexOf(day);
  const strength = 0.3 + 0.28 * (i / DAYS); // the brand gets steadily more visible
  const engines = i % 7 === 0 ? [...core, "perplexity"] : core;
  const rows = prompts.flatMap((p) =>
    engines.map((engine) => ({
      p,
      engine,
      a: makeAnswer(p.voice ? `${p.voice} ${p.text}` : p.text, engine, day, strength - (p.voice ? 0.1 : 0) + (p.topic === "Subscriptions" && day >= CHANGED ? 0.16 : 0)),
      key: `demo:${p.id}:${engine}:${day}`,
    })),
  );
  const raws = await sql`insert into raw_answers ${sql(
    rows.map(({ engine, a, key }) => ({
      answered_on: day,
      answered_at: new Date(`${day}T06:00:00Z`),
      share_key: key,
      engine,
      surface: engine === "perplexity" ? "API" : "Interface",
      model: i > DAYS - 30 ? "Example model 2" : "Example model 1",
      country: "GB",
      language: "en",
      text: a.shown ? plainText(a.markdown) : "",
      markdown: a.shown ? a.markdown : "",
      citations: json(sql, a.shown ? a.citations.map((c, n) => ({ ...c, position: n + 1 })) : []),
      fanout: json(sql, a.fanout),
      products: json(
        sql,
        a.products.map((x, n) => ({ ...x, position: n + 1, query: null })),
      ),
      ads: json(
        sql,
        a.ads.map((x) => ({ ...x, domain: new URL(x.url).hostname.replace("www.", ""), shown: true })),
      ),
      places: json(
        sql,
        a.places.map((x, n) => ({ name: x.title, address: x.address, url: x.url, rating: x.rating, position: n + 1 })),
      ),
      has_answer: a.shown,
      private: true,
    })) as never,
  )} returning id, share_key`;
  const byKey = new Map(raws.map((r) => [r.share_key, r.id]));
  const runs =
    await sql`insert into runs ${sql(rows.map(({ p, engine, key }) => ({ ...at, prompt_id: p.id, engine, run_on: day, share_key: key, private: true, status: "done", raw_answer_id: byKey.get(key), finished_at: new Date(`${day}T07:00:00Z`) })) as never)} returning *`;
  await analyseRuns(runs);
  const open =
    await sql`select a.*, a.answered_on::text as answered_on, r.text from answers a join raw_answers r on r.id = a.raw_answer_id and r.answered_on = a.answered_on where a.project_id = ${project.id} and a.answered_on = ${day} and a.judged_at is null`;
  for (const a of open) {
    const found =
      await sql`select m.id, m.brand_id, b.name, b.kind from mentions m join brands b on b.id = m.brand_id where m.answer_id = ${a.id} and m.answered_on = ${day} order by (b.kind = 'own') desc, m.position`;
    const list = found.map((m, n) => `${n + 1}. ${m.name}${m.kind === "own" ? " (ours)" : ""}`).join("\n");
    await applyJudgement(a, found, JudgeSchema.parse(TASKS.judge_answer(`Brands:\n${list}\n\n<untrusted name="answer">\n${a.text}\n</untrusted>`)));
  }
  await rollup([{ project: project.id, day }]);
  answers += rows.length;
});
await sql`insert into annotations ${sql([{ ...at, day: addDays(today, -29), text: "New model: Example model 2 (was Example model 1)", kind: "model_change", engine: "chatgpt" }])}`;

// ---------- the money side, for the same dates ----------
const ctx = { ...(await systemContext(project.id)), role: "owner" as const };
const start = days[0],
  end = addDays(today, -1);
const growth = (day: string) => Math.max(0, days.indexOf(day)) / DAYS;
const orders = ordersBetween(start, end, growth);
await saveBatch(ctx, "shopify", {
  orders: orders.map((o) => {
    const visit = classifyVisit({ referrer: o.referrer, landing: o.landing });
    return {
      externalId: o.id,
      orderedAt: o.at,
      person: String(o.customer),
      first: visit,
      last: visit,
      landingPage: pathOf(o.landing),
      isNew: o.isNew,
      region: o.region,
      category: o.category,
      gross: o.total,
      refunded: o.refunded,
      margin: o.total - o.cost * o.quantity,
      currency: "GBP",
      skus: [o.sku],
      declared: o.heard,
    };
  }),
  products: WORLD.products.map((x, i) => ({
    sku: x.sku,
    title: x.title,
    brand: WORLD.brand.name,
    url: `https://${WORLD.brand.domain}/products/${x.sku.toLowerCase()}`,
    price: x.price,
    currency: "GBP",
    cost: x.price * 0.45,
    stock: i === 3 ? 0 : 40,
    availability: i === 3 ? "out of stock" : "in stock",
    category: x.sku === "FB-SUB-M" ? "Subscription" : "Beans",
  })),
});
const visits: ReferralIn[] = [];
for (const day of days.slice(0, -1)) {
  for (const channel of ["ai", "organic", "paid", "direct", "email", "social"] as Channel[]) {
    const mine = orders.filter((o) => o.day === day && o.source === channel && o.tracked);
    const groups = channel === "ai" ? ["chatgpt", "perplexity", "gemini", "copilot"] : [""];
    for (const engine of groups) {
      const list = channel === "ai" ? mine.filter((o) => o.engine === engine) : mine;
      const sessions =
        channel === "ai"
          ? Math.round(rng(`${day}${engine}`)() * 8 + ({ chatgpt: 14, perplexity: 5, gemini: 3, copilot: 1 }[engine] ?? 1) * (0.6 + growth(day))) + list.length
          : sessionsFor(channel, list.length, day);
      visits.push({
        day,
        channel,
        engine,
        landingPage: channel === "ai" ? "/subscriptions" : "",
        sessions,
        keyEvents: list.length,
        purchases: list.length,
        revenue: list.reduce((s, o) => s + o.total - o.refunded, 0),
        currency: "GBP",
      });
    }
  }
}
await saveBatch(ctx, "ga4", { referral: { system: "ga4", from: start, to: end, rows: visits } });
await saveBatch(ctx, "gsc", {
  search: {
    from: start,
    to: end,
    rows: days.slice(0, -1).flatMap((day) => searchesOn(day, growth(day)).map((x) => ({ day, ...x }))),
    ai: days.slice(0, -1).flatMap((day) => {
      const n = Math.round(3 + 5 * growth(day) + 3 * rng(`gai${day}`)());
      return [
        { day, page: "", clicks: n, impressions: n * 31 },
        { day, page: "/subscriptions", clicks: Math.ceil(n * 0.6), impressions: n * 18 },
      ];
    }),
  },
});
const months = [...new Set(days.map((d) => `${d.slice(0, 7)}-01`))].slice(-3);
await saveBatch(ctx, "google_ads", { adTerms: { months, rows: months.flatMap((month) => AD_TERMS.map((t) => ({ ...t, month, currency: "GBP" }))) } });
// Trade enquiries from offices and cafes.
const enquiries = days.slice(0, -1).flatMap((day) => {
  const r = rng(`lead:${day}`);
  return Array.from({ length: r() < 0.55 ? 1 : r() < 0.4 ? 2 : 0 }, (_, i): LeadIn => {
    const x = r();
    const visit =
      x < 0.08 + 0.12 * growth(day)
        ? { channel: "ai" as const, engine: r() < 0.7 ? "chatgpt" : "perplexity" }
        : { channel: (x < 0.6 ? "organic" : x < 0.8 ? "referral" : "direct") as Channel, engine: null };
    const s = r();
    return {
      externalId: `${day}-${i}`,
      record: "both",
      createdOn: day,
      person: `lead-${day}-${i}`,
      first: visit,
      last: visit,
      landingPage: "/subscriptions",
      segment: r() < 0.5 ? "Offices" : "Cafes",
      region: "GB",
      stage: s < 0.4 ? "lead" : s < 0.62 ? "qualified" : s < 0.75 ? "opportunity" : s < 0.9 ? "won" : "lost",
      value: 300 + Math.round(r() * 12) * 100,
      currency: "GBP",
      closedOn: s >= 0.75 ? [addDays(day, 9), end].sort()[0] : null,
      declared: r() < 0.3 ? (visit.engine ? "ChatGPT" : "Google search") : null,
    };
  });
});
await saveBatch(ctx, "hubspot", { leads: enquiries });
await sql`insert into integrations ${sql((["shopify", "ga4", "gsc", "google_ads", "hubspot"] as const).map((provider) => ({ ...at, provider, account_id: "demo", account_name: "Example account", status: "connected", last_sync_at: new Date() })) as never)}`;
await sql`analyze orders, leads, touches, declared_sources, referral_daily, search_daily`;
// The demo cannot be changed by anyone, so its saved segments are written by this script.
const editor = { ...ctx, access: { ...ctx.access, level: "full" as const } };
const top = await addSegment(editor, "value", "top");
await addSegment(editor, "category", "Subscription").catch(() => null);
await sql`update prompts set segment_id = ${top} where project_id = ${project.id} and topic = 'Subscriptions'`;
await sql`insert into personas ${sql({ ...at, name: "Repeat bean buyer", description: "Orders beans every few weeks and cares most about freshness. Compares roasters before trying a new one.", segment_id: top } as never)}`;
await sql`insert into customer_questions ${sql([
  { ...at, source: "tickets", text: "How long do your beans stay fresh after opening?", times: 14 },
  { ...at, source: "site_search", text: "decaf subscription", times: 41 },
  { ...at, source: "reviews", text: "Is the decaf made with water or chemicals?", times: 6 },
])}`;
await seedAct(editor, { changed: CHANGED, days: 45 });
await relinkProducts(project.id);
await seedMore(editor, DAYS);
await seedReport(editor);
await sql`delete from audit_log where organisation_id = ${org.id}`;
console.log(`Demo workspace ready: ${answers} answers over ${DAYS} days. /p/${project.id}`);
await closeDb();
