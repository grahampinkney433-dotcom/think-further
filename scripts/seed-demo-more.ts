/** The demo's product feed, forum pages, mentions, pages for AI crawlers, workflows and industry board. All made up here. */
import { db, json } from "../src/lib/db";
import { addDays, isoDay } from "../src/lib/format";
import type { Ctx } from "../src/services/context";
import { deployEdge, previewEdge } from "../src/services/edge";
import { shoppingAudit } from "../src/services/products";
import { saveWorkflow } from "../src/services/workflows";
import { rng, WORLD } from "../tests/mocks/world";

/** The made-up board has its own industry, so it can never mix with a real one. */
export const DEMO_SECTOR = "demo";
export const DEMO_PERSONA = {
  name: "Office manager",
  description: "Orders coffee for a team and has a monthly budget to keep to.",
  voice: "I buy coffee for an office of 12 people and have to stay under £60 a month.",
};

/** Runs while the stand-in website is up. */
export async function seedPages(ctx: Ctx): Promise<void> {
  const site = `https://${WORLD.brand.domain}`;
  const owner = { ...ctx, role: "owner" as const };
  await deployEdge(owner, await previewEdge(owner, `${site}/subscriptions`));
  await previewEdge(owner, `${site}/about`);
  await shoppingAudit(owner, `${site}/products/fb-sub-m`);
}
export async function seedMore(ctx: Ctx, days: number): Promise<void> {
  const sql = db();
  const at = { organisation_id: ctx.organisationId, project_id: ctx.projectId as string };
  const today = isoDay();
  const prompts = await sql`select id, text from prompts where project_id = ${ctx.projectId} and persona_id is null order by created_at, text`;
  const brands = await sql`select id, name, kind from brands where project_id = ${ctx.projectId}`;

  // Forum and video pages that rank, once a week.
  const PAGES = [
    [
      "reddit",
      "https://www.reddit.com/r/coffee_example/comments/abc/best_uk_roaster",
      "Best UK roaster right now?",
      "Old Quay Roasters gets my vote, Kettle Lane a close second.",
      ["Old Quay Roasters", "Kettle Lane"],
      false,
    ],
    [
      "youtube",
      "https://www.youtube.com/watch?v=example1234",
      "I tried 7 coffee subscriptions",
      "Fernbrook, Old Quay, Brightbean and four more, side by side.",
      ["Old Quay Roasters", "Brightbean"],
      true,
    ],
    ["reddit", "https://www.reddit.com/r/espresso_example/comments/def/beans_under_10", "Good espresso beans under a tenner?", "Brightbean if you like it dark.", ["Brightbean"], false],
    ["forum", "https://homebarista.example/forum/decaf-that-tastes-good", "Decaf that actually tastes good", "The Fernbrook evening one surprised me.", [], true],
    ["quora", "https://www.quora.com/Is-a-coffee-subscription-worth-it-example", "Is a coffee subscription worth it?", "Only if it lets you pause.", [], false],
  ] as const;
  const threads = [];
  for (let d = 0; d < Math.min(days, 84); d += 7)
    for (const [i, p] of prompts.entries()) {
      const r = rng(`thread:${p.text}:${d}`);
      const [channel, url, title, snippet, rivals, own] = PAGES[(i + (r() < 0.2 ? 1 : 0)) % PAGES.length];
      threads.push({
        ...at,
        prompt_id: p.id,
        seen_on: addDays(today, -d),
        channel,
        url,
        title,
        snippet,
        rank: 2 + Math.floor(r() * 9),
        cited: channel !== "quora" && r() < 0.6,
        own_named: own,
        rivals: [...rivals],
      });
    }
  await sql`insert into ranked_threads ${sql(threads as never)} on conflict do nothing`;
  // New mentions, more of them lately.
  const named = brands.filter((b) => ["own", "competitor"].includes(b.kind)).slice(0, 3);
  const SAID = ["is it worth the money?", "my honest review", "better than the supermarket", "first order arrived", "how fresh is it really?", "gift box opened"];
  const mentions = named.flatMap((b, n) =>
    Array.from({ length: n ? 9 : 14 }, (_, i) => {
      const r = rng(`mention:${b.name}:${i}`);
      const channel = ["reddit", "youtube", "tiktok", "web"][Math.floor(r() * 4)];
      const host = { reddit: "www.reddit.com/r/coffee_example", youtube: "www.youtube.com/watch", tiktok: "www.tiktok.com/@example", web: "coffeenotes.example/post" }[channel];
      const first = addDays(today, -Math.floor(r() ** 1.5 * 80));
      return {
        ...at,
        brand_id: b.id,
        channel,
        url: `https://${host}/${b.name.toLowerCase().replace(/\W+/g, "-")}-${i}`,
        title: `${b.name}: ${SAID[i % SAID.length]}`,
        snippet: `Somebody talks about ${b.name} here.`,
        rank: 1 + (i % 9),
        query: `"${b.name}"`,
        first_seen: first,
        seen_on: addDays(today, -(i % 6)),
      };
    }),
  );
  await sql`insert into web_mentions ${sql(mentions as never)} on conflict do nothing`;
  await sql`insert into research_ads ${sql([
    { domain: "dailygrindreview.example", payload: { google: true, sellers: 14, contact: "https://www.dailygrindreview.example/media-kit", read: true } },
    { domain: "homebarista.example", payload: { google: true, sellers: 6, contact: null, read: true } },
  ] as never)} on conflict (domain) do nothing`;

  // One assistant quotes an old price, and two products have fuller listings than the rest.
  await sql`update product_mentions m set price = 8.5 from products p where p.id = m.product_id and p.project_id = ${ctx.projectId} and p.sku = 'FB-ESP-250' and m.engine = 'chatgpt' and m.seen_on > current_date - 21`;
  await sql`update products set gtin = '5012345678900', image_url = ${`https://${WORLD.brand.domain}/pictures/coffee.jpg`}, shipping = 'Free over £25', description = 'A smooth, chocolatey coffee roasted to order in Yorkshire and posted within a day. Suits espresso, moka pots and milk drinks. Comes as whole beans or ground for your brewer, in a bag you can recycle.' where project_id = ${ctx.projectId} and sku in ('FB-ESP-250','FB-FIL-250')`;

  // Software using a browser.
  const visits = [];
  for (let d = 0; d < 28; d++)
    for (const [page, base] of [
      ["/subscriptions", 2],
      ["/products/fb-sub-m", 1.4],
      ["/shop", 1],
    ] as const)
      for (const signs of ["webdriver", "dead_centre,no_movement"]) {
        const n = Math.floor(rng(`agent:${page}:${signs}:${d}`)() * base * 1.6);
        if (n) visits.push({ ...at, day: addDays(today, -d), page, signs, visits: n });
      }
  await sql`insert into agent_visits ${sql(visits as never)}`;
  await sql`update projects set watch_agents = true, benchmark_opt_in = true, sector = ${DEMO_SECTOR} where id = ${ctx.projectId}`;
  await sql`insert into benchmarks ${sql({
    sector: DEMO_SECTOR,
    country: "GB",
    day: today,
    workspaces: 11,
    answers: 2640,
    payload: json(sql, {
      quartiles: { p25: 0.2, p50: 0.35, p75: 0.5 },
      brands: [
        ["Old Quay Roasters", "oldquay.example", 0.61],
        ["Fernbrook Coffee", WORLD.brand.domain, 0.49],
        ["Kettle Lane", "kettlelane.example", 0.46],
        ["Brightbean", "brightbean.example", 0.34],
        ["Moorland Coffee Co", "moorlandcoffee.example", 0.22],
      ].map(([name, domain, rate]) => ({ name, domain, mentions: Math.round(Number(rate) * 2640), rate, low: Number(rate) - 0.02, high: Number(rate) + 0.02 })),
      engines: ["chatgpt", "gemini", "ai_overviews", "ai_mode"].map((engine) => ({ engine, answers: 660 })),
    }),
  } as never)} on conflict (sector, country, day) do update set payload = excluded.payload`;

  // What the team asked the assistant to keep, and jobs that run themselves.
  await sql`insert into agent_memories ${sql([
    { ...at, kind: "memory", name: "Shop in Leeds", content: "We open our first shop in Leeds in March." },
    { ...at, kind: "memory", name: "Main goal", content: "More monthly subscriptions, not more single bags." },
    { ...at, kind: "skill", name: "Trade enquiry check", content: "Look at questions offices and cafes ask. Say where we are named, who beats us, and one page to improve." },
  ])}`;
  const guide = await saveWorkflow(ctx, {
    name: "Monthly brief for a weak topic",
    trigger: { type: "schedule", every: "month" },
    steps: [
      { kind: "look_up", ask: "Which topic are we named in least, and what do people ask in it?" },
      { kind: "content", type: "brief", promptIds: prompts.slice(0, 2).map((p) => p.id) },
      { kind: "approve", ask: "Is this the right page to write next?" },
      { kind: "task", title: "Write the page in the approved brief" },
    ],
  });
  const grid = await saveWorkflow(ctx, {
    name: "Check a list of pages",
    trigger: { type: "manual", columns: ["Page"] },
    steps: [
      { kind: "audit_page", url: "{{Page}}" },
      { kind: "write", ask: "List the two fixes that matter most on {{Page}}." },
    ],
  });
  const note = await saveWorkflow(ctx, {
    name: "Monday note",
    kind: "routine",
    trigger: { type: "schedule", every: "week" },
    steps: [{ kind: "look_up", ask: "What changed last week, and what should we do first?", skill: "Weekly review" }, { kind: "notify" }],
  });
  const when = (d: number) => new Date(Date.now() - d * 86_400_000);
  const out = (kind: string, title: string, text: string, d: number) => ({ kind, title, text, at: when(d).toISOString() });
  const found =
    "Assistants name you least when people ask about **gifts**. Old Quay Roasters comes up most.\n\n- People ask for a price limit.\n- They want to know if it can be posted straight to someone.";
  const batch = crypto.randomUUID();
  await sql`insert into workflow_runs ${sql(
    [
      {
        workflow_id: guide,
        batch_id: null,
        input: {},
        status: "waiting_approval",
        step: 2,
        outputs: [
          out("look_up", "What we found", found, 1),
          out("content", "Plan: coffee gifts by price", "**The short answer:** Pick a gift by how they make coffee at home.\n\n## What should I spend?\n\n- Under £10\n- £10 to £30", 1),
        ],
        created_at: when(1),
        finished_at: null,
      },
      {
        workflow_id: note,
        batch_id: null,
        input: {},
        status: "done",
        step: 2,
        outputs: [
          out(
            "look_up",
            "What we found",
            "You were named more often last week, most of all by ChatGPT. The change is bigger than normal variation.\n\nFirst job: let PerplexityBot into your site.",
            3,
          ),
        ],
        created_at: when(3),
        finished_at: when(3),
      },
      ...["/subscriptions", "/shop", "/about"].map((p, i) => ({
        workflow_id: grid,
        batch_id: batch,
        input: { Page: `https://${WORLD.brand.domain}${p}` },
        status: i === 2 ? "failed" : "done",
        step: i === 2 ? 0 : 2,
        outputs:
          i === 2
            ? []
            : [out("audit_page", `Page check: ${p}`, `Score: ${78 - i * 9} out of 100.`, 6), out("write", "Text", "1. Put the price in the first paragraph.\n2. Add who wrote the page.", 6)],
        error: i === 2 ? "We could not read that page." : null,
        created_at: when(6),
        finished_at: when(6),
      })),
    ].map((r) => ({ error: null, ...at, ...r, input: json(sql, r.input), outputs: json(sql, r.outputs) })) as never,
  )}`;
  await sql`update workflows w set last_run_at = (select max(created_at) from workflow_runs r where r.workflow_id = w.id) where w.project_id = ${ctx.projectId}`;
}
