/** Builds the labelled demo workspace. Everything in it is made up and generated here: no outside service is called and nothing is queued. */
import { existsSync } from "node:fs";
import { classifyPrompt } from "../src/lib/classify";
import { ENGINES } from "../src/lib/config";
import { asService, closeDb, db, json } from "../src/lib/db";
import { addDays, isoDay } from "../src/lib/format";
import { pool } from "../src/lib/http";
import { plainText } from "../src/lib/text";
import { analyseRuns, applyJudgement, brandsOf, JudgeSchema, rollup } from "../src/services/analysis";
import { TASKS } from "../tests/mocks/llm";
import { makeAnswer, WORLD } from "../tests/mocks/world";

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
  await sql`insert into prompts ${sql(texts.map((text, i) => ({ ...at, text, country: "GB", topic: topic(text), demand: [2400, 880, 1300, 90, 720, 1900, 40, 320, 590, 480][i % 10], demand_source: "demo", commercial_value: /buy|best|subscription/.test(text) ? 0.8 : 0.4, tags: i % 4 ? [] : ["priority"], ...classifyPrompt(text, brands), created_at: new Date(Date.now() - DAYS * 86_400_000) })))} returning id, text`;
await sql`select app.ensure_partitions(${Math.ceil(DAYS / 28) + 1}, 2)`;

const core = ENGINES.filter((e) => e.core).map((e) => e.id);
let answers = 0;
const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i - DAYS + 1));
await pool(days, 4, async (day) => {
  const i = days.indexOf(day);
  const strength = 0.3 + 0.28 * (i / DAYS); // the brand gets steadily more visible
  const engines = i % 7 === 0 ? [...core, "perplexity"] : core;
  const rows = prompts.flatMap((p) => engines.map((engine) => ({ p, engine, a: makeAnswer(p.text, engine, day, strength), key: `demo:${p.id}:${engine}:${day}` })));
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
await sql`insert into annotations ${sql([
  { ...at, day: addDays(today, -45), text: "New subscriptions page", kind: "note", engine: null },
  { ...at, day: addDays(today, -29), text: "New model: Example model 2 (was Example model 1)", kind: "model_change", engine: "chatgpt" },
])}`;
console.log(`Demo workspace ready: ${answers} answers over ${DAYS} days. /p/${project.id}`);
await closeDb();
