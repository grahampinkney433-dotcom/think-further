import { promises as dns } from "node:dns";
import { BlockList, isIP } from "node:net";
import { classifyVisit } from "@/lib/attribution";
import { type Bot, botIn, type LogLine, readLogs } from "@/lib/bot-logs";
import { bots, audit as rules } from "@/lib/config";
import { sha256, token } from "@/lib/crypto";
import { asService, db, json, type Row } from "@/lib/db";
import { publicList } from "@/lib/endpoints";
import { forbidden, UserError } from "@/lib/errors";
import { isoDay } from "@/lib/format";
import { pool, requestJson } from "@/lib/http";
import { log } from "@/lib/log";
import { assertAdmin, assertCanWrite, audit, type Ctx, read, systemContext } from "./context";
import type { Filter } from "./measure";
import { spendMeter } from "./quota";

export const LOG_SOURCES = {
  cloudflare: "Cloudflare",
  cloudfront: "Amazon CloudFront",
  fastly: "Fastly",
  akamai: "Akamai",
  gcp: "Google Cloud",
  vercel: "Vercel",
  netlify: "Netlify",
  wordpress: "WordPress plugin",
  webhook: "Anything else",
  file: "Uploaded file",
} as const;
export type LogSource = keyof typeof LOG_SOURCES;

// ---------- is it really that crawler? ----------
/** The address ranges a crawler's owner publishes, kept for a day. Null when the list cannot be read. */
async function rangesOf(url: string): Promise<BlockList | null> {
  const key = `botips:${url}`;
  const [hit] = await db()`select payload, expires_at > now() as fresh from research_cache where key = ${key}`;
  let ranges = hit?.payload as string[] | undefined;
  if (!hit?.fresh) {
    try {
      const data = await requestJson<{ prefixes?: Record<string, string>[] }>("Crawler addresses", publicList(url));
      const fresh = (data.prefixes ?? []).flatMap((p) => [p.ipv4Prefix, p.ipv6Prefix].filter(Boolean));
      if (fresh.length) {
        ranges = fresh;
        await db()`insert into research_cache (key, payload, expires_at) values (${key}, ${json(db(), fresh)}, now() + interval '1 day') on conflict (key) do update set payload = excluded.payload, fetched_at = now(), expires_at = excluded.expires_at`;
      }
    } catch (e) {
      log("warn", "bots.ranges_failed", { reason: (e as Error).message });
    }
  }
  if (!ranges) return null;
  const list = new BlockList();
  for (const r of ranges) {
    const [ip, bits] = r.split("/");
    const v = isIP(ip);
    if (v) list.addSubnet(ip, Number(bits ?? (v === 4 ? 32 : 128)), v === 4 ? "ipv4" : "ipv6");
  }
  return list;
}
export const resolver = { reverse: (ip: string) => dns.reverse(ip), lookup: async (host: string) => (await dns.lookup(host, { all: true })).map((a) => a.address) };
/** Looks the address up by name, then the name by address. Both must agree, because anyone can set their own reverse name. */
async function nameMatches(ip: string, domains: string[]): Promise<boolean | null> {
  const wait = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), 3000).unref())]);
  try {
    for (const name of await wait(resolver.reverse(ip))) {
      const host = name.toLowerCase().replace(/\.$/, "");
      if (domains.some((d) => host.endsWith(`.${d}`)) && (await wait(resolver.lookup(host))).includes(ip)) return true;
    }
    return false;
  } catch (e) {
    return /ENOTFOUND|ENODATA/.test(String((e as { code?: string }).code)) ? false : null;
  }
}
export type Proof = "verified" | "spoofed" | "unverifiable";
export async function prove(pairs: { bot: Bot; ip: string }[]): Promise<Map<string, Proof>> {
  const out = new Map<string, Proof>();
  const unique = [...new Map(pairs.map((p) => [`${p.bot.token}|${p.ip}`, p])).values()];
  const lists = new Map<string, BlockList | null>();
  for (const url of new Set(unique.map((p) => p.bot.ipListUrl).filter((u): u is string => Boolean(u)))) lists.set(url, await rangesOf(url));
  let lookups = 0;
  await pool(unique, 10, async ({ bot, ip }) => {
    const key = `${bot.token}|${ip}`;
    const v = isIP(ip);
    if (!v) return void out.set(key, "unverifiable");
    const list = bot.ipListUrl ? lists.get(bot.ipListUrl) : null;
    if (list?.check(ip, v === 4 ? "ipv4" : "ipv6")) return void out.set(key, "verified");
    if (bot.rdns.length && lookups++ < rules.reverseDnsPerBatch) {
      const named = await nameMatches(ip, bot.rdns);
      if (named) return void out.set(key, "verified");
      if (named === null) return void out.set(key, "unverifiable");
      return void out.set(key, "spoofed");
    }
    out.set(key, list ? "spoofed" : "unverifiable");
  });
  return out;
}

// ---------- receiving ----------
/** Keeps hourly counts by crawler and page. No visitor's address is stored, and people are only counted when an AI assistant sent them. */
export async function saveLogs(ctx: Ctx, lines: LogLine[]): Promise<{ bots: number; visits: number }> {
  const cutoff = Date.now() - 45 * 86_400_000,
    soon = Date.now() + 3_600_000;
  const recent = lines.filter((l) => l.at.getTime() > cutoff && l.at.getTime() < soon);
  const seen = recent.flatMap((l) => {
    const bot = botIn(l.userAgent);
    return bot ? [{ ...l, bot }] : [];
  });
  const visits = new Map<string, { day: string; engine: string; page: string; n: number }>();
  for (const l of recent) {
    if (!l.referrer || botIn(l.userAgent) || /bot|crawl|spider|curl|python|monitor/i.test(l.userAgent) || l.status >= 400 || /\.\w{2,5}$/.test(l.path)) continue;
    const v = classifyVisit({ referrer: l.referrer, landing: l.path, site: ctx.project.domain });
    if (v?.channel !== "ai" || !v.engine) continue;
    const key = `${isoDay(l.at)}|${v.engine}|${l.path}`;
    const was = visits.get(key);
    if (was) was.n++;
    else visits.set(key, { day: isoDay(l.at), engine: v.engine, page: l.path, n: 1 });
  }
  if (!seen.length && !visits.size) return { bots: 0, visits: 0 };
  if (seen.length) await spendMeter(ctx, "bot_hits", seen.length, ctx.access.plan.fairUse.botHitsPerMonth, "Your plan's limit for crawler visits has been reached this month.");
  const proof = await prove(seen);
  const groups = new Map<string, Row>();
  for (const l of seen) {
    const hour = new Date(Math.floor(l.at.getTime() / 3_600_000) * 3_600_000);
    const verified = proof.get(`${l.bot.token}|${l.ip}`) as Proof;
    const key = [hour.getTime(), l.bot.token, verified, l.path, l.status].join("|");
    const was = groups.get(key);
    if (was) was.hits++;
    else
      groups.set(key, {
        organisation_id: ctx.organisationId,
        project_id: ctx.projectId,
        day: isoDay(hour),
        hour,
        bot: l.bot.token,
        operator: l.bot.operator,
        purpose: l.bot.purpose,
        verified,
        path: l.path,
        status_code: l.status,
        hits: 1,
      });
  }
  const rows = [...groups.values()];
  await asService(async (tx) => {
    for (const month of new Set(rows.map((r) => (r.day as string).slice(0, 7)))) if (month < isoDay().slice(0, 7)) await tx`select app.ensure_partitions(2, 0)`;
    for (let i = 0; i < rows.length; i += 1000)
      await tx`insert into bot_hits ${tx(rows.slice(i, i + 1000) as never)} on conflict (project_id, hour, bot, verified, path, status_code, day) do update set hits = bot_hits.hits + excluded.hits`;
    for (const v of visits.values())
      await tx`insert into referral_daily (organisation_id, project_id, day, source_system, channel, engine, landing_page, sessions) values (${ctx.organisationId}, ${ctx.projectId}, ${v.day}, 'logs', 'ai', ${v.engine}, ${v.page}, ${v.n})
        on conflict (project_id, day, source_system, channel, engine, landing_page) do update set sessions = referral_daily.sessions + excluded.sessions`;
  });
  return { bots: seen.length, visits: [...visits.values()].reduce((s, v) => s + v.n, 0) };
}
/** Same batch, same answer: services resend when a reply is slow, and a repeat must not double the counts. */
async function once<T>(ctx: Ctx, body: string, again: () => T, work: () => Promise<T>): Promise<T> {
  const key = `logbatch:${ctx.projectId}:${sha256(body)}`;
  const rows = await db()`insert into research_cache (key, payload, expires_at) values (${key}, '1', now() + interval '3 days') on conflict (key) do nothing returning key`;
  if (!rows.length) return again();
  try {
    return await work();
  } catch (e) {
    await db()`delete from research_cache where key = ${key}`;
    throw e;
  }
}
export async function receiveLogs(secret: string, body: string): Promise<{ bots: number; visits: number }> {
  const [source] = await db()`select * from bot_sources where token_hash = ${sha256(secret)}`;
  if (!source) throw forbidden("That log key is not valid.");
  const ctx = await systemContext(source.project_id);
  if (ctx.organisation.is_demo) throw forbidden();
  assertCanWrite(ctx);
  await db()`update bot_sources set last_received_at = now() where id = ${source.id}`;
  const { lines } = readLogs(body);
  const none = { bots: 0, visits: 0 };
  return lines.length
    ? once(
        ctx,
        body,
        () => none,
        () => saveLogs(ctx, lines),
      )
    : none;
}
export async function uploadLogs(ctx: Ctx, body: string): Promise<{ lines: number; unread: number; bots: number; visits: number }> {
  assertCanWrite(ctx);
  const { lines, unread } = readLogs(body);
  if (!lines.length) throw new UserError("We could not read that file. Use your server's access log, or JSON with a time, user agent, address, path and status.");
  const saved = await once(
    ctx,
    body,
    (): { bots: number; visits: number } => {
      throw new UserError("You have already uploaded this file.");
    },
    () => saveLogs(ctx, lines),
  );
  return { lines: lines.length, unread, ...saved };
}
export const logSources = (ctx: Ctx) => read(ctx, (tx) => tx`select id, kind, name, created_at, last_received_at from bot_sources where project_id = ${ctx.projectId} order by created_at`);
export async function addLogSource(ctx: Ctx, kind: string): Promise<string> {
  assertAdmin(ctx);
  assertCanWrite(ctx);
  if (!(kind in LOG_SOURCES) || kind === "file") throw new UserError("Choose where your logs come from.");
  const secret = token("log");
  await db()`insert into bot_sources (organisation_id, project_id, kind, name, token_hash) values (${ctx.organisationId}, ${ctx.projectId}, ${kind}, ${LOG_SOURCES[kind as LogSource]}, ${sha256(secret)})`;
  await audit(ctx, "logs.source_added", LOG_SOURCES[kind as LogSource]);
  return secret;
}
export async function removeLogSource(ctx: Ctx, id: string): Promise<void> {
  assertAdmin(ctx);
  await db()`delete from bot_sources where id = ${id} and project_id = ${ctx.projectId}`;
  await audit(ctx, "logs.source_removed");
}

// ---------- reports ----------
export type BotReport = {
  bots: { bot: string; operator: string; purpose: string; verified: number; spoofed: number; unverifiable: number; errors: number; pages: number; last: string }[];
  pages: { path: string; hits: number; bots: string[]; errors: number; cited: number }[];
  days: { day: string; purpose: string; hits: number }[];
  visits: { engine: string; page: string; n: number }[];
  /** Pages AI links to that no search crawler has read in these dates, and the reverse. */
  neverRead: { url: string; citations: number }[];
};
export async function botReport(ctx: Ctx, f: Pick<Filter, "from" | "to">): Promise<BotReport> {
  return read(ctx, async (tx) => {
    const span = tx`project_id = ${ctx.projectId} and day between ${f.from} and ${f.to}`;
    const list =
      await tx`select bot, max(operator) as operator, max(purpose) as purpose, coalesce(sum(hits) filter (where verified = 'verified'), 0)::int as verified, coalesce(sum(hits) filter (where verified = 'spoofed'), 0)::int as spoofed,
      coalesce(sum(hits) filter (where verified = 'unverifiable'), 0)::int as unverifiable, coalesce(sum(hits) filter (where status_code >= 400 and verified <> 'spoofed'), 0)::int as errors, count(distinct path)::int as pages, max(hour)::text as last from bot_hits where ${span} group by bot order by 4 desc, 6 desc`;
    const pages =
      await tx`with cited as (select regexp_replace(regexp_replace(url, '^https?://[^/]+', ''), '[?#].*$', '') as path, count(*)::int as n from citations where project_id = ${ctx.projectId} and source_type = 'owned' and answered_on between ${f.from} and ${f.to} group by 1)
      select b.path, sum(hits)::int as hits, array_agg(distinct operator) as bots, coalesce(sum(hits) filter (where status_code >= 400), 0)::int as errors, coalesce(max(c.n), 0)::int as cited from bot_hits b left join cited c on coalesce(nullif(rtrim(c.path, '/'), ''), '/') = coalesce(nullif(rtrim(b.path, '/'), ''), '/') where b.${tx.unsafe("project_id")} = ${ctx.projectId} and day between ${f.from} and ${f.to} and verified <> 'spoofed' group by b.path order by 2 desc limit 100`;
    const days = await tx`select day::text as day, purpose, sum(hits)::int as hits from bot_hits where ${span} and verified <> 'spoofed' group by 1, 2 order by 1`;
    const visits = await tx`select engine, landing_page as page, sum(sessions)::int as n from referral_daily where ${span} and source_system = 'logs' group by 1, 2 order by 3 desc limit 50`;
    const never = await tx`select url, count(*)::int as citations from citations c where project_id = ${ctx.projectId} and source_type = 'owned' and answered_on between ${f.from} and ${f.to}
      and not exists (select 1 from bot_hits b where b.project_id = c.project_id and b.day between ${f.from} and ${f.to} and b.purpose <> 'training' and b.verified <> 'spoofed' and rtrim(b.path, '/') = rtrim(regexp_replace(regexp_replace(c.url, '^https?://[^/]+', ''), '[?#].*$', ''), '/')) group by url order by 2 desc limit 20`;
    return { bots: list, pages, days, visits, neverRead: list.length ? never : [] } as unknown as BotReport;
  });
}
export const BOT_COUNT = bots.length;
