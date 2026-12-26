import { type Access, accessFor, canRead, canTrack, canWrite, type SubscriptionState } from "@/lib/access";
import { asService, db, type Row, type Session, type Tx, withSession } from "@/lib/db";
import { forbidden, notFound, paymentRequired } from "@/lib/errors";

export type Role = "owner" | "admin" | "editor" | "viewer" | "client" | "api" | "share" | "system";
export type OrgCtx = { session: Session; organisationId: string; organisation: Row; userId: string | null; role: Role; access: Access; actor: "user" | "api" | "agent" | "share" | "system" };
export type Ctx = OrgCtx & { projectId: string; project: Row };

const WRITERS: Role[] = ["owner", "admin", "editor", "api"];
const ADMINS: Role[] = ["owner", "admin"];

async function subscriptionOf(organisationId: string): Promise<{ org: Row; access: Access } | null> {
  const [org] = await db()`select o.*, row_to_json(s) as subscription from organisations o left join subscriptions s on s.organisation_id = o.id where o.id = ${organisationId}`;
  if (!org) return null;
  return { org, access: accessFor(org.subscription as SubscriptionState | null, Date.now(), org.is_demo) };
}

export async function orgContext(userId: string, organisationId: string): Promise<OrgCtx> {
  const session: Session = { kind: "user", userId };
  const [member] = await withSession(session, (tx) => tx`select role from members where organisation_id = ${organisationId} and user_id = ${userId}`);
  const found = await subscriptionOf(organisationId);
  // Anyone signed in may look round the demo. Nobody can change it.
  const role: Role | undefined = member?.role ?? (found?.org.is_demo ? "viewer" : undefined);
  if (!found || !role) throw notFound("That workspace");
  return { session, organisationId, organisation: found.org, userId, role, access: found.access, actor: "user" };
}

export async function projectContext(userId: string, projectId: string): Promise<Ctx> {
  const session: Session = { kind: "user", userId };
  const [project] = await withSession(session, (tx) => tx`select * from projects where id = ${projectId} and archived_at is null`);
  if (!project) throw notFound("That project");
  return { ...(await orgContext(userId, project.organisation_id)), projectId, project };
}

/** For API keys and share links. The session itself already limits what can be read. */
export async function scopedContext(session: Session & { organisationId: string }, projectId: string, role: "api" | "share"): Promise<Ctx> {
  const [project] = await withSession(session, (tx) => tx`select * from projects where id = ${projectId} and archived_at is null`);
  const found = project && (await subscriptionOf(session.organisationId));
  if (!found) throw notFound("That project");
  return { session, organisationId: session.organisationId, organisation: found.org, userId: null, role, access: found.access, actor: role, projectId, project };
}

/** For background jobs, which act for the workspace and not for a person. */
export async function systemContext(projectId: string): Promise<Ctx> {
  const [project] = await db()`select * from projects where id = ${projectId}`;
  const found = project && (await subscriptionOf(project.organisation_id));
  if (!found) throw notFound("That project");
  const session: Session = { kind: "api", organisationId: project.organisation_id, projectIds: null, canWrite: true };
  return { session, organisationId: project.organisation_id, organisation: found.org, userId: null, role: "system", access: found.access, actor: "system", projectId, project };
}

export async function read<T>(ctx: OrgCtx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!canRead(ctx.access)) throw paymentRequired(ctx.access.reason ?? "Start your free trial to use the app.");
  return withSession(ctx.session, fn);
}
export function assertCanWrite(ctx: OrgCtx): void {
  if (!canWrite(ctx.access)) throw paymentRequired(ctx.access.reason ?? "Your account is read-only.");
  if (ctx.role === "system") return;
  if (!WRITERS.includes(ctx.role)) throw forbidden();
  if (ctx.session.kind === "api" && !ctx.session.canWrite) throw forbidden("This API key can only read.");
}
export async function write<T>(ctx: OrgCtx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  assertCanWrite(ctx);
  return withSession(ctx.session, fn);
}
export function assertAdmin(ctx: OrgCtx): void {
  if (!ADMINS.includes(ctx.role)) throw forbidden("Only an owner or admin can do that.");
}
export function assertCanTrack(ctx: OrgCtx): void {
  if (!canTrack(ctx.access)) throw paymentRequired(ctx.access.reason ?? "Tracking has stopped.");
}

export async function audit(ctx: OrgCtx, action: string, target?: string | null, detail: Record<string, unknown> = {}): Promise<void> {
  await db()`insert into audit_log (organisation_id, project_id, user_id, actor, action, target, detail)
    values (${ctx.organisationId}, ${(ctx as Partial<Ctx>).projectId ?? null}, ${ctx.userId}, ${ctx.actor}, ${action}, ${target ?? null}, ${db().json(detail as never)})`;
}
export { asService };

/** When a workspace requires single sign-on, only owners may still use a password, so nobody is locked out. */
export const needsSso = (ctx: OrgCtx, user: { sso: boolean }): boolean => Boolean(ctx.organisation.sso_required) && !user.sso && ctx.role !== "owner";
