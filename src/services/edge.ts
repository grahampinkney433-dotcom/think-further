import { scoring } from "@/lib/config";
import { token as newToken, sha256 } from "@/lib/crypto";
import { asService, db, lock, type Row } from "@/lib/db";
import { agentVersion, compareVersions, humanText } from "@/lib/edge";
import { UserError } from "@/lib/errors";
import { log } from "@/lib/log";
import { safeFetch } from "@/lib/net";
import { assertAdmin, assertCanWrite, audit, type Ctx, read, systemContext, write } from "./context";
import { rateLimit } from "./ratelimit";
import { isOwn, normalUrl, ownDomains } from "./site";

const MIN = scoring.edgeSimilarityMin;
async function fresh(ctx: Ctx, url: string) {
  const r = await safeFetch(url, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AlugenceBot/1.0 (+https://alugence.ai/bot)" } });
  if (r.status !== 200) throw new UserError(`That page answered with code ${r.status}.`);
  if (!isOwn(r.url, await ownDomains(ctx))) throw new UserError("That page is not on your website.");
  if (!/html/.test(r.headers.get("content-type") ?? "")) throw new UserError("That address is not a web page.");
  return r;
}
/** Makes a version for AI crawlers and tests it against the live page. A version that fails is saved as blocked, with the reason. */
export async function previewEdge(ctx: Ctx, input: string): Promise<string> {
  assertCanWrite(ctx);
  const typed = normalUrl(/^https?:/.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  if (!typed || !isOwn(typed, await ownDomains(ctx))) throw new UserError("Enter the address of a page on your own website.");
  await rateLimit("edge", ctx.projectId, 60, 3600);
  const page = await fresh(ctx, typed);
  const url = normalUrl(page.url) as string;
  return save(ctx, url, page.body);
}
async function save(ctx: Ctx, url: string, human: string): Promise<string> {
  const made = agentVersion(human, url);
  const c = compareVersions(human, made.html, MIN);
  return asService(async (tx) => {
    await lock(tx, `edge:${ctx.projectId}:${url}`);
    const [{ v }] = await tx`select coalesce(max(version), 0) + 1 as v from edge_deployments where project_id = ${ctx.projectId} and url = ${url}`;
    await tx`delete from edge_deployments where project_id = ${ctx.projectId} and url = ${url} and status in ('preview','blocked')`;
    const text = humanText(human, url);
    const [r] = await tx`insert into edge_deployments ${tx({
      organisation_id: ctx.organisationId,
      project_id: ctx.projectId,
      url,
      version: v,
      human_text_hash: sha256(text),
      human_text: text.slice(0, 60_000),
      agent_html: made.html,
      similarity: c.similarity,
      status: c.ok ? "preview" : "blocked",
      blocked_reason: c.reason,
      notes: made.notes,
      created_by: ctx.userId,
      checked_at: new Date(),
    } as never)} returning id`;
    return r.id as string;
  });
}
/** Puts a version live. The page is read again first, so a price changed since the preview cannot slip through. */
export async function deployEdge(ctx: Ctx, id: string): Promise<{ replaced: boolean }> {
  assertAdmin(ctx);
  const [d] = await read(ctx, (tx) => tx`select * from edge_deployments where id = ${id} and project_id = ${ctx.projectId}`);
  if (!d) throw new UserError("That version has gone. Make a new preview.");
  if (d.status === "blocked") throw new UserError(`This version is blocked. ${d.blocked_reason}`);
  const page = await fresh(ctx, d.url);
  const c = compareVersions(page.body, d.agent_html, MIN);
  if (!c.ok) {
    await write(
      ctx,
      (tx) =>
        tx`update edge_deployments set status = 'blocked', blocked_reason = ${`The page has changed since this was made. ${c.reason}`}, similarity = ${c.similarity} where id = ${id} and status <> 'deployed'`,
    );
    throw new UserError(`The page has changed since this was made. ${c.reason} Make a new preview.`);
  }
  const limit = ctx.access.plan.fairUse.edgePages;
  const replaced = await asService(async (tx) => {
    await lock(tx, `edge:${ctx.organisationId}`);
    const old = await tx`update edge_deployments set status = 'rolled_back' where project_id = ${ctx.projectId} and url = ${d.url} and status = 'deployed' and id <> ${id} returning id`;
    const [{ n }] = await tx`select count(*)::int as n from edge_deployments where organisation_id = ${ctx.organisationId} and status = 'deployed'`;
    if (n >= limit) throw new UserError(`Your plan covers ${limit} pages. Take one down first, or move up a plan.`);
    await tx`update edge_deployments set status = 'deployed', deployed_at = now(), checked_at = now(), similarity = ${c.similarity} where id = ${id}`;
    return old.length > 0;
  });
  await audit(ctx, "edge.deployed", d.url, { version: d.version, similarity: Number(c.similarity.toFixed(4)) });
  return { replaced };
}
/** Stops serving a page's version. With a version number, an earlier one goes back in its place if it still matches the page. */
export async function rollbackEdge(ctx: Ctx, id: string, to?: string): Promise<void> {
  assertAdmin(ctx);
  const [d] = await write(ctx, (tx) => tx`update edge_deployments set status = 'rolled_back' where id = ${id} and project_id = ${ctx.projectId} and status = 'deployed' returning url, version`);
  if (!d) throw new UserError("That page is not live.");
  await audit(ctx, "edge.rolled_back", d.url, { version: d.version });
  if (to) await deployEdge(ctx, to);
}
export const edgePages = (ctx: Ctx) =>
  read(
    ctx,
    (tx) =>
      tx`select id, url, version, similarity::float, status, blocked_reason, notes, served, last_served_at, checked_at, created_at, deployed_at from edge_deployments where project_id = ${ctx.projectId} order by (status = 'deployed') desc, url, version desc limit 300`,
  );
export const edgeVersion = async (ctx: Ctx, id: string): Promise<Row | undefined> =>
  (await read(ctx, (tx) => tx`select * from edge_deployments where id = ${id} and project_id = ${ctx.projectId}`))[0];
export const edgeHistory = (ctx: Ctx) =>
  read(ctx, (tx) => tx`select action, target, detail, actor, created_at from audit_log where organisation_id = ${ctx.organisationId} and action like 'edge.%' order by id desc limit 50`);

export const edgeSettings = async (ctx: Ctx): Promise<Row | undefined> =>
  (await read(ctx, (tx) => tx`select enabled, last_seen_at, created_at from edge_settings where project_id = ${ctx.projectId}`))[0];
/** A new key for the Worker. The old one stops at once. */
export async function newEdgeKey(ctx: Ctx): Promise<string> {
  assertAdmin(ctx);
  const secret = newToken("edge");
  await write(
    ctx,
    (tx) =>
      tx`insert into edge_settings (project_id, organisation_id, token_hash) values (${ctx.projectId}, ${ctx.organisationId}, ${sha256(secret)}) on conflict (project_id) do update set token_hash = excluded.token_hash, last_seen_at = null`,
  );
  await audit(ctx, "edge.key_made", ctx.project.domain);
  return secret;
}
/** The off switch. With it off the Worker gets nothing and every visitor sees the normal page. */
export async function switchEdge(ctx: Ctx, on: boolean): Promise<void> {
  assertAdmin(ctx);
  await write(ctx, (tx) => tx`update edge_settings set enabled = ${on} where project_id = ${ctx.projectId}`);
  await audit(ctx, on ? "edge.switched_on" : "edge.switched_off", ctx.project.domain);
}
/** Called by the Worker. Null means "serve the normal page". */
export async function edgeFor(secret: string, input: string): Promise<{ html: string; version: number; url: string } | null> {
  if (!/^edge_[\w-]{20,}$/.test(secret)) return null;
  const [s] = await db()`update edge_settings set last_seen_at = now() where token_hash = ${sha256(secret)} returning project_id, enabled`;
  const url = normalUrl(input);
  if (!s?.enabled || !url) return null;
  const ctx = await systemContext(s.project_id).catch(() => null);
  if (ctx?.access.level !== "full") return null;
  const [d] =
    await db()`update edge_deployments set served = served + 1, last_served_at = now() where project_id = ${s.project_id} and url = ${url} and status = 'deployed' returning agent_html, version, url`;
  return d ? { html: d.agent_html, version: d.version, url: d.url } : null;
}
/** Every day each live version is compared with its page. If the page moved on, a new version is made, or the old one comes down. */
export async function recheckEdge(projectId?: string): Promise<{ same: number; renewed: number; stopped: number }> {
  const n = { same: 0, renewed: 0, stopped: 0 };
  const rows =
    await db()`select id, project_id, url, human_text_hash, agent_html from edge_deployments where status = 'deployed' ${projectId ? db()`and project_id = ${projectId}` : db()`and checked_at < now() - interval '20 hours'`} order by checked_at limit 3000`;
  const stopAt = Date.now() + 200_000; // the oldest go first and the rest wait an hour
  for (const d of rows) {
    if (Date.now() > stopAt) break;
    const ctx = await systemContext(d.project_id);
    try {
      const page = await fresh(ctx, d.url);
      if (sha256(humanText(page.body, d.url)) === d.human_text_hash && compareVersions(page.body, d.agent_html, MIN).ok) {
        await db()`update edge_deployments set checked_at = now() where id = ${d.id}`;
        n.same++;
        continue;
      }
      const id = await save(ctx, d.url, page.body);
      const [next] = await db()`select status, version, blocked_reason from edge_deployments where id = ${id}`;
      await asService(async (tx) => {
        await tx`update edge_deployments set status = 'rolled_back' where id = ${d.id}`;
        if (next.status === "preview") await tx`update edge_deployments set status = 'deployed', deployed_at = now() where id = ${id}`;
      });
      await audit(ctx, next.status === "preview" ? "edge.renewed" : "edge.stopped", d.url, next.status === "preview" ? { version: next.version } : { reason: next.blocked_reason });
      next.status === "preview" ? n.renewed++ : n.stopped++;
    } catch (e) {
      // The page cannot be read, so we cannot promise the copy still matches it.
      await db()`update edge_deployments set status = 'rolled_back', checked_at = now() where id = ${d.id}`;
      await audit(ctx, "edge.stopped", d.url, { reason: (e as Error).message.slice(0, 200) });
      log("warn", "edge.stopped", { reason: (e as Error).message });
      n.stopped++;
    }
  }
  return n;
}
