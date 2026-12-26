/** The demo's website checks, crawler visits, wrong claims, tests, writing and tasks. All made up here. The "website" it reads is a local stand-in. */
import { createServer } from "node:http";
import bots from "../config/bots.json" with { type: "json" };
import { db, json } from "../src/lib/db";
import { addDays, isoDay } from "../src/lib/format";
import { openCorrection, updateCorrections } from "../src/services/accuracy";
import { research, saveContent } from "../src/services/content";
import type { Ctx } from "../src/services/context";
import { recordChange } from "../src/services/lift";
import { lastDays } from "../src/services/measure";
import { fillOutreach, moveOutreach, outreach } from "../src/services/outreach";
import { recommendations, refreshRecommendations } from "../src/services/recommend";
import { accessCheck, runCrawl } from "../src/services/site";
import { addTask, moveTask } from "../src/services/tasks";
import { FERNBROOK, handleSites, pages } from "../tests/mocks/sites";
import { rng, WORLD } from "../tests/mocks/world";
import { seedPages } from "./seed-demo-more";

const FACTS = [
  ["price", "Monthly subscription", "£17 a month for 500g"],
  ["feature", "UK postage", "Free on every order"],
  ["feature", "Cancelling", "Pause, skip or cancel at any time"],
  ["feature", "Roasting", "Roasted to order and posted within a day"],
  ["availability", "Decaf", "Made with the water process, no chemicals"],
] as const;
const ARTICLE = `Choose a coffee subscription that roasts to order, posts quickly and lets you pause. That keeps the beans fresh and the cost under control.

## How much does a coffee subscription cost?

A Fernbrook monthly subscription costs £17 for 500g, and postage is free in the UK. Compare the price for the same weight, not the price of the bag.

## Which roaster has the freshest beans?

Look for a roast date on the bag, not a best before date. We roast to order and post within a day.

| What to compare | Why it matters |
| --- | --- |
| Roast date | Tells you how fresh the beans are |
| Postage | Can add several pounds to a small bag |
| Pausing | Stops coffee piling up when you are away |

## Can I pause or cancel?

Yes. Pause, skip or cancel at any time from your account. [ADD: a link to the account page]
`;
const BRIEF = `**Who it is for:** People choosing their first coffee subscription.

**The short answer:** Pick a roaster that roasts to order, posts within a day and lets you pause.

## What should I look for?

- Roast date
- Postage
- How easy it is to pause

## What does it cost?

- State our price: £17 a month for 500g
- Explain how to compare by weight

## Facts still needed

- [ADD: how many people subscribe today]
`;

const FILLER =
  "We buy beans from a handful of farms and roast them in small batches in Yorkshire. Every bag carries its roast date. Tell us how you make your coffee and we grind it to suit, or send whole beans. Orders leave the roastery within a day and postage is free in the UK. If a bag is not right, tell us and we will send another. Our team tastes every batch before it goes out, and writes the tasting notes by hand. You can visit the roastery on the first Saturday of each month to see how it works and try the new coffees before anyone else.";

export async function seedAct(ctx: Ctx, o: { changed: string; days: number }): Promise<void> {
  const sql = db();
  const at = { organisation_id: ctx.organisationId, project_id: ctx.projectId as string };
  const today = isoDay();
  const prompts = await sql`select id, text, topic from prompts where project_id = ${ctx.projectId} order by created_at, text`;
  const subs = prompts.filter((p) => p.topic === "Subscriptions").map((p) => p.id as string);

  // Facts, voice and wrong claims.
  await sql`insert into brand_facts ${sql(FACTS.map(([category, subject, value]) => ({ ...at, category, subject, value, source_url: `https://${WORLD.brand.domain}/subscriptions` })))}`;
  await sql`insert into brand_kits ${sql({ ...at, tone: "Warm, plain and brief. We say “you”, never “consumers”.", approved_claims: ["Roasted to order", "Free UK postage"], banned_phrases: ["world class", "game changer"] } as never)} on conflict (project_id) do nothing`;
  const [price] = await sql`select id, category, subject, value, source_url as url from brand_facts where project_id = ${ctx.projectId} and category = 'price'`;
  await sql`update claims set verdict = case when claim like '%£17%' then 'match' else 'wrong' end, fact_id = ${price.id}, checked_at = now(), explanation = ${`Your fact: ${price.subject}, ${price.value}.`} where project_id = ${ctx.projectId}`;
  const [wrong] = await sql`select max(subject) as subject, max(claim) as claim, array_agg(id) as ids from claims where project_id = ${ctx.projectId} and verdict = 'wrong'`;
  if (wrong?.ids) await openCorrection(ctx, wrong, price as never);
  await sql`insert into custom_attributes ${sql({ ...at, label: "Fresh", synonyms: ["fresh beans", "freshness"] } as never)} on conflict do nothing`;

  // The website, read from a stand-in on this machine.
  const server = createServer((req, res) => {
    if (!handleSites(req, res, new URL(req.url ?? "/", "http://localhost"))) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const was = { base: process.env.MOCK_BASE_URL, env: process.env.APP_ENV };
  process.env.MOCK_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.APP_ENV = "development";
  const site = WORLD.brand.domain;
  pages.set(`${site}/robots.txt`, {
    type: "text/plain",
    html: `User-agent: *\nAllow: /\n\nUser-agent: PerplexityBot\nDisallow: /\n\nUser-agent: Google-Extended\nDisallow: /\n\nSitemap: https://${site}/sitemap.xml\n`,
  });
  // The stand-in pages are very short. These read more like a real shop, apart from the one built with JavaScript.
  for (const [path, html] of Object.entries(FERNBROOK)) if (path !== "/thin") pages.set(`${site}${path}`, { html: html.replace("</main>", `<p>${FILLER}</p></main>`) });
  try {
    await updateCorrections(ctx);
    for (const [i, score] of [58, 61, 61, 66].entries()) {
      const when = new Date(Date.now() - (28 - i * 7) * 86_400_000);
      await sql`insert into audits ${sql({ ...at, kind: "site", target: site, status: "done", score, page_limit: 50, summary: json(sql, { pages: 9, found: 9, inSitemap: 7, issues: 30 - i * 3, failed: 0 }), created_at: when, finished_at: when } as never)}`;
    }
    const [crawl] = await sql`insert into audits ${sql({ ...at, kind: "site", target: site, status: "queued", page_limit: 50 } as never)} returning id`;
    await runCrawl(crawl.id);
    await accessCheck(ctx, true);
    await seedPages(ctx);
  } finally {
    server.close();
    process.env.MOCK_BASE_URL = was.base;
    if (was.base === undefined) delete process.env.MOCK_BASE_URL;
    if (was.env === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = was.env;
  }

  // Crawler visits, hour by hour.
  const paths = ["/", "/subscriptions", "/shop", "/about", ...WORLD.products.map((p) => `/products/${p.sku.toLowerCase()}`)];
  const SIZE: Record<string, number> = { "OAI-SearchBot": 9, GPTBot: 14, "ChatGPT-User": 7, ClaudeBot: 6, "Claude-SearchBot": 2, PerplexityBot: 3, "Perplexity-User": 2, bingbot: 11, Googlebot: 26 };
  const hits = [];
  for (let d = o.days; d >= 0; d--) {
    const day = addDays(today, -d);
    for (const b of bots.filter((x) => SIZE[x.token])) {
      const r = rng(`bot:${b.token}:${day}`);
      const n = Math.round(SIZE[b.token] * (0.6 + r() * 0.8) * (b.purpose === "user" ? 1 + (o.days - d) / o.days : 1));
      const seen = new Set<string>();
      for (let i = 0; i < n; i++) {
        const hour = `${day}T${String(Math.floor(r() * (d ? 24 : new Date().getUTCHours() + 1))).padStart(2, "0")}:00:00Z`;
        const path = paths[Math.floor(r() ** 1.7 * (paths.length - 1))];
        const verified = b.ipListUrl || b.rdns.length ? (r() < 0.93 ? "verified" : "spoofed") : "unverifiable";
        const key = `${hour}${path}${verified}`;
        if (seen.has(key)) continue;
        seen.add(key);
        hits.push({ ...at, day, hour, bot: b.token, operator: b.operator, purpose: b.purpose, verified, path, status_code: path === "/about" && r() < 0.2 ? 500 : 200, hits: 1 + Math.floor(r() * 3) });
      }
    }
  }
  for (let i = 0; i < hits.length; i += 1000) await sql`insert into bot_hits ${sql(hits.slice(i, i + 1000) as never)} on conflict do nothing`;
  await sql`insert into bot_sources ${sql({ ...at, kind: "cloudflare", name: "Cloudflare", token_hash: `demo-${ctx.projectId}`, last_received_at: new Date() } as never)}`;

  // Two tests: one that worked, one that did not.
  await recordChange(ctx, { title: "New subscriptions page", madeOn: o.changed, url: `https://${site}/subscriptions`, promptIds: subs, days: 28 });
  const beans = prompts.filter((p) => p.topic === "Beans").slice(0, 3);
  await recordChange(ctx, {
    title: "Added questions and answers to the espresso page",
    madeOn: addDays(today, -20),
    url: `https://${site}/shop`,
    promptIds: beans.map((p) => p.id as string),
    days: 14,
  });

  // Writing.
  const r = await research(ctx, subs.slice(0, 3));
  const stored = { research: r, brief: null, changes: [], sources: FACTS.map(([, s, v]) => `${s}: ${v}`), sourceUrls: [`https://${site}/subscriptions`] };
  for (const [kind, title, body, status] of [
    ["article", "How to choose a coffee subscription", ARTICLE, "review"],
    ["brief", "Plan: how to choose a coffee subscription", BRIEF, "approved"],
  ] as const) {
    const [c] = await sql`insert into content_items ${sql({ ...at, kind, title, body, status, prompt_ids: subs.slice(0, 3), brief: json(sql, stored) } as never)} returning id`;
    await saveContent(ctx, c.id, { title, body });
  }

  // Jobs.
  await fillOutreach(ctx, lastDays(28));
  const [first] = await outreach(ctx);
  if (first) await moveOutreach(ctx, first.id, { status: "contacted" });
  await refreshRecommendations(ctx);
  const [top] = await recommendations(ctx);
  if (top) await addTask(ctx, { title: top.title, detail: `${top.why}\n\n${top.how}`, recommendationId: top.id, dueOn: addDays(today, 5) });
  const started = await addTask(ctx, { title: "Add the roast date to every product page", dueOn: addDays(today, 2) });
  await moveTask(ctx, started, "doing");
  const done = await addTask(ctx, { title: "Publish the new subscriptions page" });
  await moveTask(ctx, done, "done", `https://${site}/subscriptions`);
}
