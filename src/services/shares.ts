import { checkPassword, hashPassword, safeEqual, sha256, sign, token, verifySigned } from "@/lib/crypto";
import { db, type Row, type Session } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { notFound, UserError } from "@/lib/errors";
import { audit, type Ctx, read, scopedContext, write } from "./context";
import { dashboard } from "./dashboards";
import { rateLimit } from "./ratelimit";

export const shares = (ctx: Ctx, dashboardId?: string) =>
  read(
    ctx,
    (tx) => tx`select s.id, s.name, s.hint, s.expires_at, s.password_hash is not null as locked, s.show_revenue, s.views, s.last_viewed_at, s.created_at, d.name as dashboard, d.id as dashboard_id
    from share_links s join dashboards d on d.id = s.dashboard_id where s.project_id = ${ctx.projectId} and s.revoked_at is null ${dashboardId ? tx`and s.dashboard_id = ${dashboardId}` : tx``} order by s.created_at desc`,
  );

/** The address is shown once. Only its hash is kept, so a copy of our database cannot open anyone's link. */
export async function createShare(ctx: Ctx, dashboardId: string, i: { name: string; days: number | null; password: string; showRevenue: boolean }): Promise<string> {
  const d = await dashboard(ctx, dashboardId);
  if (i.days !== null && (i.days < 1 || i.days > 365)) throw new UserError("Choose between 1 and 365 days.");
  if (i.password && i.password.length < 6) throw new UserError("Use a password of at least 6 characters.");
  const secret = token("s", 24);
  await write(
    ctx,
    (tx) => tx`insert into share_links (organisation_id, project_id, dashboard_id, token_hash, password_hash, expires_at, created_by, name, hint, show_revenue) values
      (${ctx.organisationId}, ${ctx.projectId}, ${dashboardId}, ${sha256(secret)}, ${i.password ? hashPassword(i.password) : null}, ${i.days ? new Date(Date.now() + i.days * 86_400_000) : null}, ${ctx.userId}, ${i.name.trim().slice(0, 80) || d.name}, ${secret.slice(0, 6)}, ${i.showRevenue})`,
  );
  await audit(ctx, "share.created", d.name, { days: i.days, password: Boolean(i.password), revenue: i.showRevenue });
  const [kit] = await read(ctx, (tx) => tx`select report_domain from brand_kits where project_id = ${ctx.projectId} and report_domain_verified_at is not null`);
  return kit?.report_domain ? `https://${kit.report_domain}/s/${secret}` : appUrl(`/s/${secret}`);
}
export async function revokeShare(ctx: Ctx, id: string): Promise<void> {
  const rows = await write(ctx, (tx) => tx`update share_links set revoked_at = now() where id = ${id} and project_id = ${ctx.projectId} and revoked_at is null returning name`);
  if (!rows.length) throw notFound("That link");
  await audit(ctx, "share.revoked", rows[0].name);
}

export type Opened = { state: "missing" } | { state: "expired" } | { state: "locked"; id: string } | { state: "open"; share: Row; ctx: Ctx };
/** `host` is set when the page is opened on a customer's own report domain, which may show only that customer's links. */
export async function openShare(secret: string, pass: string | undefined, host: string | null): Promise<Opened> {
  if (!/^s_[\w-]{20,60}$/.test(secret)) return { state: "missing" };
  const [s] = await db()`select s.*, k.report_domain, k.report_domain_verified_at from share_links s join projects p on p.id = s.project_id and p.archived_at is null
    left join brand_kits k on k.project_id = s.project_id where s.token_hash = ${sha256(secret)} and s.revoked_at is null`;
  if (!s || (host && (s.report_domain !== host || !s.report_domain_verified_at))) return { state: "missing" };
  if (s.expires_at && s.expires_at < new Date()) return { state: "expired" };
  if (s.password_hash) {
    const p = pass ? verifySigned<{ share: string; v: string }>(pass) : null;
    if (!p || p.share !== s.id || !safeEqual(p.v, sha256(s.password_hash).slice(0, 16))) return { state: "locked", id: s.id };
  }
  const session: Session & { organisationId: string } = { kind: "share", organisationId: s.organisation_id, projectId: s.project_id };
  return { state: "open", share: s, ctx: await scopedContext(session, s.project_id, "share") };
}
/** Checks the password and returns a pass for this link that lasts a day. Changing the password ends every pass. */
export async function unlockShare(secret: string, password: string, ip: string): Promise<string> {
  await rateLimit("share_password", `${sha256(secret)}`, 30, 3600);
  await rateLimit("share_password_ip", ip, 20, 900);
  const [s] = await db()`select id, password_hash from share_links where token_hash = ${sha256(secret)} and revoked_at is null and (expires_at is null or expires_at > now())`;
  if (!s?.password_hash || !checkPassword(password, s.password_hash)) throw new UserError("That password is not right.");
  return sign({ share: s.id, v: sha256(s.password_hash).slice(0, 16) }, 86_400);
}
export const countView = (id: string) => db()`update share_links set views = views + 1, last_viewed_at = now() where id = ${id}`;
