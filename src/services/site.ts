import { enqueue } from "@/jobs/queue";
import { bots, audit as rules } from "@/lib/config";
import { asService, db, json, type Row } from "@/lib/db";
import { hostOf, isUnder } from "@/lib/domains";
import { quotaReached, UserError } from "@/lib/errors";
import { pool } from "@/lib/http";
import { log } from "@/lib/log";
import { type Fetched, safeFetch } from "@/lib/net";
import { type CheckResult, checkPage, type PageReport, problemOf } from "@/lib/page-checks";
import { parseRobots, type Robots, robotsAllow } from "@/lib/robots";
import { assertCanTrack, assertCanWrite, type Ctx, read, systemContext, write } from "./context";
import { spendMeter, usage } from "./quota";

const OURS = "AlugenceBot";
const NOT_PAGES = /\.(?:jpe?g|png|gif|webp|avif|svg|ico|css|js|mjs|json|xml|pdf|zip|gz|mp4|webm|mp3|woff2?|ttf|docx?|xlsx?)$/i;

/** One address per page: no fragment, no tracking codes, no trailing slash. */
export function normalUrl(input: string, base?: string): string | null {
  try {
    const u = new URL(input, base);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|msclkid|mc_|ref$|variant$)/i.test(k)) u.searchParams.delete(k);
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, "") || "/";
    return u.href;
  } catch {
    return null;
  }
}
export const ownDomains = async (ctx: Ctx): Promise<string[]> =>
  (
    await read(
      ctx,
      (tx) =>
        tx`select distinct d from (select domain as d from projects where id = ${ctx.projectId} union all select unnest(domains) from brands where project_id = ${ctx.projectId} and kind in ('own','sub_brand','product_line') and status = 'active') x`,
    )
  ).map((r) => r.d as string);
export const isOwn = (url: string, domains: string[]): boolean => {
  const h = hostOf(url);
  return Boolean(h && domains.some((d) => isUnder(h, d)));
};

/** robots.txt as crawlers treat it: a missing file allows everything, and a server error allows nothing. */
export async function robotsOf(origin: string): Promise<{ robots: Robots; body: string | null; status: number }> {
  const r = await safeFetch(`${origin}/robots.txt`, { maxBytes: 600_000 }).catch(() => null);
  const ok = r && r.status === 200 && !/^\s*</.test(r.body);
  return { robots: ok ? parseRobots(r.body) : { groups: new Map(), sitemaps: [] }, body: ok ? r.body : null, status: r?.status ?? 0 };
}
/** Page addresses from the sitemaps, following sitemap indexes up to a sensible size. */
export async function sitemapUrls(origin: string, listed: string[], cap = 5000): Promise<Set<string>> {
  const queue = listed.length ? [...listed] : [`${origin}/sitemap.xml`];
  const seen = new Set<string>(),
    out = new Set<string>();
  while (queue.length && seen.size < 12 && out.size < cap) {
    const at = queue.shift() as string;
    if (seen.has(at)) continue;
    seen.add(at);
    const r = await safeFetch(at, { maxBytes: 12_000_000, headers: { accept: "application/xml,text/xml,*/*" } }).catch(() => null);
    if (r?.status !== 200) continue;
    const found = [...r.body.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    if (/<sitemapindex/i.test(r.body)) queue.push(...found.slice(0, 20));
    else for (const u of found) if (out.size < cap) out.add(normalUrl(u) ?? u);
  }
  return out;
}

export async function inspect(url: string, robots: Robots | null, sitemap: Set<string> | null): Promise<{ report: PageReport; fetched: Fetched }> {
  const f = await safeFetch(url, { maxBytes: 6_000_000 });
  const type = f.headers.get("content-type") ?? "";
  if (f.status === 200 && type && !/html/i.test(type)) throw new UserError("That address is a file, not a web page.");
  const at = normalUrl(f.url) ?? f.url;
  return { report: checkPage({ url: f.url, status: f.status, headers: f.headers, body: f.body, ms: f.ms, redirects: f.redirects, robots, inSitemap: sitemap ? sitemap.has(at) : null }), fetched: f };
}

// ---------- quota ----------
async function giveBack(ctx: Ctx, n: number): Promise<void> {
  if (n > 0) await db()`update usage_counters set used = greatest(0, used - ${n}) where organisation_id = ${ctx.organisationId} and period = ${ctx.access.periodStart} and metric = 'page_audits'`;
}
const takePages = (ctx: Ctx, n: number) =>
  spendMeter(ctx, "page_audits", n, ctx.access.plan.pageAudits, `Your plan checks ${ctx.access.plan.pageAudits} pages a month, and there are not enough left for this.`);
/** Weekly checks are spread so a month never runs out before it ends. */
export const crawlSize = (ctx: Ctx): number => Math.max(5, Math.min(rules.maxPagesPerCrawl, Math.floor(ctx.access.plan.pageAudits / ctx.access.plan.projects / rules.crawlsPerMonth)));

// ---------- site crawl ----------
export async function startCrawl(ctx: Ctx, pages?: number): Promise<string> {
  assertCanWrite(ctx);
  assertCanTrack(ctx);
  const [busy] = await db()`select id from audits where project_id = ${ctx.projectId} and kind = 'site' and status in ('queued','running') and created_at > now() - interval '2 hours'`;
  if (busy) return busy.id;
  const u = await usage(ctx);
  const left = u.auditsLimit - u.auditsUsed;
  if (left < 1) throw quotaReached(`You have used all ${u.auditsLimit} page checks this month.`);
  const limit = Math.max(1, Math.min(left, rules.maxPagesPerCrawl, Math.round(pages ?? crawlSize(ctx))));
  await takePages(ctx, limit);
  const [a] =
    await db()`insert into audits (organisation_id, project_id, kind, target, page_limit, created_by) values (${ctx.organisationId}, ${ctx.projectId}, 'site', ${ctx.project.domain}, ${limit}, ${ctx.userId}) returning id`;
  await enqueue("crawl", { auditId: a.id });
  return a.id;
}

/** The words that show what a page covers: title, headings and the first part of the text. */
const gistOf = (p: PageReport["page"]): string => [p.title, p.description, ...p.headings.map((h) => h.text), p.text.slice(0, 4000)].join("\n").slice(0, 6000);
async function savePage(ctx: Ctx, auditId: string, url: string, r: PageReport, status: number): Promise<void> {
  const at = { organisation_id: ctx.organisationId, project_id: ctx.projectId };
  await db()`insert into audit_pages ${db()({ ...at, audit_id: auditId, url, status_code: status, title: r.page.title.slice(0, 300), description: r.page.description.slice(0, 400), words: r.page.words, score: r.score, kind: r.kind, gist: gistOf(r.page), checks: json(db(), r.checks) } as never)}
    on conflict (audit_id, url) do update set status_code = excluded.status_code, title = excluded.title, description = excluded.description, words = excluded.words, score = excluded.score, kind = excluded.kind, gist = excluded.gist, checks = excluded.checks, fetched_at = now()`;
}
/** Opens new issues, and closes ones that now pass. An issue someone chose to ignore stays ignored. */
export async function recordIssues(ctx: Ctx, url: string, checks: CheckResult[]): Promise<{ fixed: number }> {
  const bad = checks.filter((c) => c.result !== "pass");
  return asService(async (tx) => {
    for (const c of bad)
      await tx`insert into audit_issues (organisation_id, project_id, url, check_id, area, severity, message, found, fix, checked_at)
        values (${ctx.organisationId}, ${ctx.projectId}, ${url}, ${c.id}, ${c.area}, ${c.result === "warn" && c.severity === "high" ? "medium" : c.severity}, ${problemOf(c.id, c.label)}, ${c.found}, ${c.fix}, now())
        on conflict (project_id, url, check_id) do update set last_seen = now(), checked_at = now(), message = excluded.message, found = excluded.found, fix = excluded.fix, severity = excluded.severity,
          first_seen = case when audit_issues.status = 'fixed' then now() else audit_issues.first_seen end, fixed_at = null, status = case when audit_issues.status = 'ignored' then 'ignored' else 'open' end`;
    const good =
      await tx`update audit_issues set status = 'fixed', fixed_at = now(), checked_at = now() where project_id = ${ctx.projectId} and url = ${url} and status = 'open' and not (check_id = any(${bad.map((c) => c.id)})) and check_id not like 'bot:%' returning id`;
    return { fixed: good.length };
  });
}

/** Reads the site a few pages at a time, starting with the home page, the sitemap and pages AI already links to. */
export async function runCrawl(auditId: string): Promise<{ pages: number; score: number | null }> {
  const [a] = await db()`update audits set status = 'running' where id = ${auditId} and (status = 'queued' or (status = 'running' and created_at < now() - interval '30 minutes')) returning *`;
  if (!a) return { pages: 0, score: null };
  const ctx = await systemContext(a.project_id);
  const limit = a.page_limit as number;
  let done = 0;
  try {
    const domains = await ownDomains(ctx);
    const first = await safeFetch(`https://${a.target}/`).catch(() => safeFetch(`https://www.${String(a.target).replace(/^www\./, "")}/`));
    const origin = new URL(first.url).origin;
    const { robots } = await robotsOf(origin);
    const listed = await sitemapUrls(origin, robots.sitemaps);
    const cited = await db()`select url from citations where project_id = ${ctx.projectId} and source_type = 'owned' and answered_on > current_date - 60 group by url order by count(*) desc limit 50`;
    const open = await db()`select distinct url from audit_issues where project_id = ${ctx.projectId} and status = 'open' limit 200`;
    const seen = new Set<string>(),
      queue: string[] = [];
    const plain = (host: string) => host.replace(/^www\./, "");
    const add = (raw: string) => {
      const at = normalUrl(raw, origin);
      // One page, one check: www and plain addresses are the same site, so use the one the site itself uses.
      const u = at && plain(new URL(at).hostname) === plain(new URL(origin).hostname) ? origin + new URL(at).pathname + new URL(at).search : at;
      if (!u || seen.has(u) || !isOwn(u, domains) || NOT_PAGES.test(new URL(u).pathname) || /\/(cart|basket|checkout|account|login|wp-admin)\b/i.test(u)) return;
      seen.add(u);
      if (robotsAllow(robots, OURS, new URL(u).pathname + new URL(u).search).allowed || u === normalUrl(first.url)) queue.push(u);
    };
    add(first.url);
    // Pages with open issues come early, so a fix is noticed.
    for (const r of [...open, ...cited]) add(r.url);
    for (const u of listed) add(u);
    const scores: number[] = [],
      failed: string[] = [];
    while (queue.length && done < limit) {
      const batch = queue.splice(0, Math.min(rules.concurrency, limit - done));
      done += batch.length;
      await pool(batch, rules.concurrency, async (url) => {
        try {
          const { report, fetched } = await inspect(url, robots, listed.size ? listed : null);
          await savePage(ctx, auditId, url, report, fetched.status);
          await recordIssues(ctx, url, report.checks);
          scores.push(report.score);
          for (const l of report.page.links) if (!/nofollow/.test(l.rel)) add(l.href);
        } catch (e) {
          failed.push(url);
          log("warn", "crawl.page_failed", { reason: (e as Error).message });
        }
      });
    }
    const score = scores.length ? Math.round(scores.reduce((s, v) => s + v, 0) / scores.length) : null;
    const [issues] = await db()`select count(*)::int as n from audit_issues where project_id = ${ctx.projectId} and status = 'open'`;
    await db()`update audits set status = ${scores.length ? "done" : "failed"}, score = ${score}, finished_at = now(), error = ${scores.length ? null : "We could not read any page on this site."},
      summary = ${json(db(), { pages: scores.length, failed: failed.length, found: seen.size, inSitemap: listed.size, issues: issues.n })} where id = ${auditId}`;
    await giveBack(ctx, limit - scores.length);
    return { pages: scores.length, score };
  } catch (e) {
    await giveBack(ctx, limit - done);
    await db()`update audits set status = 'failed', finished_at = now(), error = ${e instanceof UserError ? e.message : "The check stopped early. Please try again."} where id = ${auditId}`;
    if (!(e instanceof UserError)) throw e;
    return { pages: 0, score: null };
  }
}
/** Every live site, once a week. Uses only what is left of the plan's page checks. */
export async function weeklyCrawls(): Promise<number> {
  const { liveProjects } = await import("./tracking");
  const ids = await liveProjects();
  if (!ids.length) return 0;
  const due =
    await db()`select p.id from projects p where p.id = any(${ids}::uuid[]) and not exists (select 1 from audits a where a.project_id = p.id and a.kind = 'site' and a.created_at > now() - interval '6 days 12 hours')`;
  let n = 0;
  for (const p of due) {
    try {
      await startCrawl(await systemContext(p.id));
      n++;
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
    }
  }
  return n;
}

// ---------- one page ----------
export async function auditPage(ctx: Ctx, input: string): Promise<string> {
  assertCanWrite(ctx);
  const url = normalUrl(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  if (!url) throw new UserError("Enter a full page address, like https://example.com/page.");
  await takePages(ctx, 1);
  const [a] =
    await db()`insert into audits (organisation_id, project_id, kind, target, status, created_by) values (${ctx.organisationId}, ${ctx.projectId}, 'page', ${url}, 'running', ${ctx.userId}) returning id`;
  try {
    const { robots } = await robotsOf(new URL(url).origin);
    const listed = await sitemapUrls(new URL(url).origin, robots.sitemaps);
    const { report, fetched } = await inspect(url, robots, listed.size ? listed : null);
    await savePage(ctx, a.id, url, report, fetched.status);
    if (isOwn(url, await ownDomains(ctx))) await recordIssues(ctx, url, report.checks);
    await db()`update audits set status = 'done', score = ${report.score}, finished_at = now() where id = ${a.id}`;
    return a.id;
  } catch (e) {
    await giveBack(ctx, 1);
    await db()`update audits set status = 'failed', finished_at = now(), error = ${e instanceof UserError ? e.message : "We could not read that page."} where id = ${a.id}`;
    throw e;
  }
}
/** Reads the page again to see whether one problem has gone. */
export async function verifyFix(ctx: Ctx, issueId: string): Promise<{ fixed: boolean; found: string }> {
  assertCanWrite(ctx);
  const [i] = await read(ctx, (tx) => tx`select * from audit_issues where id = ${issueId} and project_id = ${ctx.projectId}`);
  if (!i) throw new UserError("That issue was not found.", 404);
  if (i.check_id.startsWith("bot:")) {
    await accessCheck(ctx, true);
    const [now] = await db()`select status, found from audit_issues where id = ${issueId}`;
    return { fixed: now.status === "fixed", found: now.found };
  }
  await takePages(ctx, 1);
  try {
    const { robots } = await robotsOf(new URL(i.url).origin);
    const listed = i.check_id === "sitemap" ? await sitemapUrls(new URL(i.url).origin, robots.sitemaps) : null;
    const { report } = await inspect(i.url, robots, listed);
    await recordIssues(ctx, i.url, i.check_id === "sitemap" ? report.checks : [...report.checks, ...(await stillOpen(ctx, i.url, "sitemap"))]);
    const c = report.checks.find((x) => x.id === i.check_id);
    return { fixed: !c || c.result === "pass", found: c?.found ?? "This check no longer applies to the page." };
  } catch (e) {
    await giveBack(ctx, 1);
    throw e;
  }
}
/** A quick re-read skips the sitemap, so an open sitemap issue must not be closed by it. */
const stillOpen = async (ctx: Ctx, url: string, id: string): Promise<CheckResult[]> =>
  (await db()`select * from audit_issues where project_id = ${ctx.projectId} and url = ${url} and check_id = ${id} and status = 'open'`).map((r) => ({
    id,
    area: r.area,
    label: r.message,
    severity: r.severity,
    result: "warn",
    found: r.found,
    fix: r.fix,
  }));
export const setIssue = (ctx: Ctx, ids: string[], status: "open" | "ignored") =>
  write(ctx, (tx) => tx`update audit_issues set status = ${status} where project_id = ${ctx.projectId} and id = any(${ids}::uuid[]) and status <> 'fixed'`);

// ---------- which AI crawlers can get in ----------
export type Access = {
  bot: string;
  operator: string;
  purpose: string;
  robots: boolean;
  rule: string | null;
  status: number | null;
  result: "open" | "robots" | "blocked" | "challenged" | "unknown";
  robotsOnly: boolean;
};
const CHALLENGE = /just a moment|attention required|verify you are human|captcha|challenge-platform|access denied|request blocked/i;
/** Reads robots.txt, then asks for the home page under each crawler's name to see whether a firewall turns it away. */
export async function accessCheck(ctx: Ctx, fresh = false): Promise<string> {
  assertCanWrite(ctx);
  const [recent] = await db()`select id from audits where project_id = ${ctx.projectId} and kind = 'access' and created_at > now() - interval '20 seconds'`;
  if (recent && !fresh) return recent.id;
  const [a] =
    await db()`insert into audits (organisation_id, project_id, kind, target, status, created_by) values (${ctx.organisationId}, ${ctx.projectId}, 'access', ${ctx.project.domain}, 'running', ${ctx.userId}) returning id`;
  try {
    const plain = await safeFetch(`https://${ctx.project.domain}/`, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AlugenceBot/1.0 (+https://alugence.ai/bot)" } });
    const origin = new URL(plain.url).origin;
    const { robots, body, status } = await robotsOf(origin);
    const rows = await pool(bots, rules.accessConcurrency, async (b): Promise<Access> => {
      const v = robotsAllow(robots, b.token, "/");
      const row = {
        bot: b.token,
        operator: b.operator,
        purpose: b.purpose,
        robots: v.allowed,
        rule: v.rule && `${v.rule} (for ${v.group === "*" ? "all crawlers" : b.token})`,
        robotsOnly: b.robotsOnly,
      };
      if (b.robotsOnly) return { ...row, status: null, result: v.allowed ? "open" : "robots" };
      const r = await safeFetch(plain.url, {
        headers: { "user-agent": `Mozilla/5.0 (compatible; ${b.token}/1.0; AlugenceBot access check; +https://alugence.ai/bot)` },
        maxBytes: 300_000,
        timeoutMs: 12_000,
      }).catch(() => null);
      const turned = r && [401, 403, 406, 429, 451, 503].includes(r.status) && plain.status < 400;
      const challenged = r && CHALLENGE.test(r.body.slice(0, 20_000)) && !CHALLENGE.test(plain.body.slice(0, 20_000));
      return { ...row, status: r?.status ?? null, result: !v.allowed ? "robots" : !r ? "unknown" : challenged ? "challenged" : turned ? "blocked" : "open" };
    });
    const useful = rows.filter((r) => r.purpose !== "training" && r.purpose !== "other");
    const open = useful.filter((r) => r.result === "open").length;
    await db()`update audits set status = 'done', score = ${Math.round((open / useful.length) * 100)}, finished_at = now(), summary = ${json(db(), { rows, robotsFound: body !== null, robotsStatus: status, homeStatus: plain.status })} where id = ${a.id}`;
    const bad = useful.filter((r) => r.result !== "open" && r.result !== "unknown");
    await asService(async (tx) => {
      for (const r of bad)
        await tx`insert into audit_issues (organisation_id, project_id, url, check_id, area, severity, message, found, fix, checked_at) values (${ctx.organisationId}, ${ctx.projectId}, ${`${origin}/`}, ${`bot:${r.bot}`}, 'access', ${["OpenAI", "Google", "Microsoft", "Perplexity", "Anthropic"].includes(r.operator) ? "high" : "low"},
          ${`${r.bot} is kept out`}, ${r.result === "robots" ? `robots.txt says ${r.rule}.` : r.result === "challenged" ? "Your site showed it a “prove you are human” page." : `Your site answered with code ${r.status}.`},
          ${r.result === "robots" ? "Change robots.txt if you want this assistant to read your site." : "Ask whoever runs your firewall or CDN to let this crawler in. Use the addresses it publishes, not only its name."}, now())
          on conflict (project_id, url, check_id) do update set last_seen = now(), checked_at = now(), found = excluded.found, fix = excluded.fix, fixed_at = null, status = case when audit_issues.status = 'ignored' then 'ignored' else 'open' end`;
      await tx`update audit_issues set status = 'fixed', fixed_at = now(), checked_at = now() where project_id = ${ctx.projectId} and status = 'open' and check_id like 'bot:%' and not (check_id = any(${bad.map((r) => `bot:${r.bot}`)}))`;
    });
    return a.id;
  } catch (e) {
    await db()`update audits set status = 'failed', finished_at = now(), error = ${e instanceof UserError ? e.message : "We could not finish this check."} where id = ${a.id}`;
    throw e;
  }
}

// ---------- reading results ----------
export const latestAudit = async (ctx: Ctx, kind: "site" | "access", done = true): Promise<Row | null> =>
  (await read(ctx, (tx) => tx`select * from audits where project_id = ${ctx.projectId} and kind = ${kind} ${done ? tx`and status = 'done'` : tx``} order by created_at desc limit 1`))[0] ?? null;
export const auditHistory = (ctx: Ctx) =>
  read(ctx, (tx) => tx`select id, score, summary, finished_at from audits where project_id = ${ctx.projectId} and kind = 'site' and status = 'done' order by created_at desc limit 26`);
export const auditWithPages = async (ctx: Ctx, id: string): Promise<{ audit: Row; pages: Row[] } | null> =>
  read(ctx, async (tx) => {
    const [a] = await tx`select * from audits where id::text = ${id} and project_id = ${ctx.projectId}`;
    return a ? { audit: a, pages: await tx`select * from audit_pages where audit_id = ${a.id} order by score, url limit 1000` } : null;
  });
export type IssueGroup = {
  check_id: string;
  area: string;
  message: string;
  fix: string;
  severity: string;
  pages: number;
  items: { id: string; url: string; found: string; status: string; fixed_at: string | null }[];
};
export const issueGroups = (ctx: Ctx, status: "open" | "fixed" | "ignored" = "open") =>
  read(
    ctx,
    (
      tx,
    ) => tx`select check_id, max(area) as area, max(message) as message, mode() within group (order by fix) as fix, (array_agg(severity order by array_position(array['high','medium','low'], severity)))[1] as severity, count(*)::int as pages,
      json_agg(json_build_object('id', id, 'url', url, 'found', found, 'status', status, 'fixed_at', fixed_at) order by url) as items
    from audit_issues where project_id = ${ctx.projectId} and status = ${status} group by check_id order by array_position(array['high','medium','low'], (array_agg(severity order by array_position(array['high','medium','low'], severity)))[1]), count(*) desc`,
  ) as unknown as Promise<IssueGroup[]>;
