import { type CreditAction, PLAN_IDS } from "@/lib/config";
import { sha256, token } from "@/lib/crypto";
import { asService, db, type Row } from "@/lib/db";
import { domainOf } from "@/lib/domains";
import { appUrl } from "@/lib/env";
import { forbidden, notFound, quotaReached, UserError } from "@/lib/errors";
import { addDays, isoDay } from "@/lib/format";
import { sendEmail } from "@/providers/email";
import { esc } from "@/providers/email/layout";
import { copyBranding } from "./branding";
import { assertAdmin, assertCanWrite, audit, type Ctx, type OrgCtx, read, write } from "./context";

export async function createOrganisation(userId: string, name: string): Promise<string> {
  const clean = name.trim().slice(0, 120);
  if (!clean) throw new UserError("Give your workspace a name.");
  return asService(async (tx) => {
    const [{ count }] = await tx`select count(*) as count from members where user_id = ${userId} and role = 'owner'`;
    if (Number(count) >= 20) throw quotaReached("You already own 20 workspaces.");
    const [org] = await tx`insert into organisations (name, billing_email) values (${clean}, (select email from profiles where id = ${userId})) returning id`;
    await tx`insert into members (organisation_id, user_id, role) values (${org.id}, ${userId}, 'owner')`;
    await tx`insert into subscriptions (organisation_id) values (${org.id})`;
    await tx`insert into audit_log (organisation_id, user_id, action, target) values (${org.id}, ${userId}, 'workspace.created', ${clean})`;
    return org.id as string;
  });
}

export async function updateOrganisation(ctx: OrgCtx, input: { name: string; billingEmail: string; currency: string; retentionMonths: number | null }): Promise<void> {
  assertAdmin(ctx);
  const max = ctx.access.plan.retentionMonths || 12;
  if (input.retentionMonths !== null && (input.retentionMonths < 1 || input.retentionMonths > max)) throw new UserError(`Choose between 1 and ${max} months on your plan.`);
  await db()`update organisations set name = ${input.name.trim().slice(0, 120) || ctx.organisation.name}, billing_email = ${input.billingEmail}, currency = ${input.currency}, retention_months = ${input.retentionMonths} where id = ${ctx.organisationId}`;
  await audit(ctx, "workspace.updated", null, { retention_months: input.retentionMonths });
}
export async function updateSso(ctx: OrgCtx, input: { domain: string | null; required: boolean }): Promise<void> {
  assertAdmin(ctx);
  const domain = input.domain ? domainOf(input.domain) : null;
  if (input.required && !domain) throw new UserError("Add your company email domain first.");
  if (domain) {
    const [ok] = await db()`select 1 from verified_domains where organisation_id = ${ctx.organisationId} and domain = ${domain} and verified_at is not null`;
    if (!ok) throw new UserError(`Verify that you own ${domain} first, under Site, then Verify your site.`);
    const [taken] = await db()`select 1 from organisations where sso_domain = ${domain} and id <> ${ctx.organisationId}`;
    if (taken) throw new UserError("Another workspace already uses that domain. Contact us and we will sort it out.");
  }
  await db()`update organisations set sso_domain = ${domain}, sso_required = ${input.required} where id = ${ctx.organisationId}`;
  await audit(ctx, "sso.updated", domain, { required: input.required });
}

// ---------- projects ----------
/** A pitch tracks for two weeks and then stops, so a prospect never uses up a client's prompts for long. */
export const PITCH_DAYS = 14;
export async function pitchTo(ctx: Ctx, to: "client" | "extend"): Promise<void> {
  assertAdmin(ctx);
  assertCanWrite(ctx);
  if (ctx.project.kind !== "pitch") throw new UserError("This is already a client project.");
  if (to === "client") await db()`update projects set kind = 'client', pitch_ends_on = null where id = ${ctx.projectId} and organisation_id = ${ctx.organisationId}`;
  else await db()`update projects set pitch_ends_on = ${addDays(isoDay(), PITCH_DAYS)} where id = ${ctx.projectId} and organisation_id = ${ctx.organisationId}`;
  await audit(ctx, to === "client" ? "pitch.won" : "pitch.extended", ctx.project.name);
}
export async function createProject(
  ctx: OrgCtx,
  input: { name: string; domain: string; country: string; language: string; industry?: string | null; kind?: "client" | "pitch"; brandName?: string },
): Promise<string> {
  // A new workspace may set up its first project before the trial starts, so the snapshot has somewhere to live.
  const [{ count }] = await db()`select count(*) as count from projects where organisation_id = ${ctx.organisationId} and archived_at is null`;
  if (Number(count) > 0) assertCanWrite(ctx);
  assertAdmin(ctx);
  if (Number(count) >= ctx.access.plan.projects)
    throw quotaReached(`The ${ctx.access.plan.name} plan covers ${ctx.access.plan.projects} project${ctx.access.plan.projects === 1 ? "" : "s"}. Archive one, or move to a bigger plan.`);
  const domain = domainOf(input.domain);
  if (!domain) throw new UserError("Enter a website address like example.com.");
  const id = await asService(async (tx) => {
    const [p] = await tx`insert into projects (organisation_id, name, domain, country, language, industry, kind, pitch_ends_on) values
      (${ctx.organisationId}, ${input.name.trim().slice(0, 120) || domain}, ${domain}, ${input.country}, ${input.language}, ${input.industry ?? null}, ${input.kind ?? "client"}, ${input.kind === "pitch" ? addDays(isoDay(), PITCH_DAYS) : null}) returning id`;
    await tx`insert into brands (organisation_id, project_id, kind, name, domains) values (${ctx.organisationId}, ${p.id}, 'own', ${(input.brandName ?? input.name).trim().slice(0, 120) || domain}, ${[domain]})`;
    await tx`insert into brand_kits (project_id, organisation_id) values (${p.id}, ${ctx.organisationId})`;
    await tx`insert into attribution_settings (project_id, organisation_id, currency) values (${p.id}, ${ctx.organisationId}, ${ctx.organisation.currency})`;
    for (const kind of ["visibility_drop", "competitor_overtakes", "new_negative_claim", "lost_citation", "bot_blocked"])
      await tx`insert into alert_rules (organisation_id, project_id, kind, emails) values (${ctx.organisationId}, ${p.id}, ${kind}, ${ctx.organisation.billing_email ? [ctx.organisation.billing_email] : []})`;
    await tx`insert into reports (organisation_id, project_id, name, sections, recipients, kind) values (${ctx.organisationId}, ${p.id}, 'Monday brief', '{}', ${ctx.organisation.billing_email ? [ctx.organisation.billing_email] : []}, 'brief')`;
    return p.id as string;
  });
  // An agency sets its look once. New projects start with the look of the newest project that has one.
  const [styled] =
    await db()`select project_id from brand_kits where organisation_id = ${ctx.organisationId} and project_id <> ${id} and (logo_data is not null or primary_colour <> '') order by updated_at desc limit 1`;
  if (styled) await copyBranding(ctx, styled.project_id, id);
  await audit(ctx, "project.created", domain);
  return id;
}
export async function updateProject(
  ctx: Ctx,
  input: Partial<{ name: string; country: string; language: string; industry: string | null; engines: string[]; score_weights: Row | null; benchmark_opt_in: boolean; timezone: string }>,
): Promise<void> {
  const values = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  if (!Object.keys(values).length) return;
  await write(ctx, (tx) => tx`update projects set ${tx({ ...values, ...(values.score_weights ? { score_weights: tx.json(values.score_weights as never) } : {}) } as Row)} where id = ${ctx.projectId}`);
  await audit(ctx, "project.updated", ctx.project.name, Object.fromEntries(Object.keys(values).map((k) => [k, true])));
}
export async function archiveProject(ctx: Ctx): Promise<void> {
  assertAdmin(ctx);
  await db()`update projects set archived_at = now() where id = ${ctx.projectId} and organisation_id = ${ctx.organisationId}`;
  await audit(ctx, "project.archived", ctx.project.name);
}

// ---------- people ----------
export const ROLES = ["owner", "admin", "editor", "viewer", "client"] as const;
export const ROLE_LABELS: Record<string, string> = { owner: "Owner", admin: "Admin", editor: "Editor", viewer: "Viewer", client: "Client (view only, chosen projects)" };

export const members = (ctx: OrgCtx) =>
  read(
    { ...ctx, access: { ...ctx.access, level: "full" } },
    (tx) =>
      tx`select m.id, m.role, m.project_ids, m.user_id, m.created_at, p.email, p.name from members m join profiles p on p.id = m.user_id where m.organisation_id = ${ctx.organisationId} order by m.created_at`,
  );
export const invites = (ctx: OrgCtx) =>
  read(
    { ...ctx, access: { ...ctx.access, level: "full" } },
    (tx) => tx`select id, email, role, expires_at from invites where organisation_id = ${ctx.organisationId} and accepted_at is null and expires_at > now() order by created_at desc`,
  );

export async function invite(ctx: OrgCtx, input: { email: string; role: string; projectIds: string[] }): Promise<string> {
  assertAdmin(ctx);
  assertCanWrite(ctx);
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("Enter a valid email address.");
  if (!["admin", "editor", "viewer", "client"].includes(input.role)) throw new UserError("Choose a role.");
  if (input.role === "client" && !input.projectIds.length) throw new UserError("Choose at least one project for a client.");
  const owned = await db()`select id from projects where organisation_id = ${ctx.organisationId} and id = any(${input.projectIds})`;
  if (owned.length !== input.projectIds.length) throw notFound("That project");
  const [existing] = await db()`select 1 from members m join profiles p on p.id = m.user_id where m.organisation_id = ${ctx.organisationId} and p.email = ${email}`;
  if (existing) throw new UserError("That person is already in this workspace.");
  const secret = token("inv");
  const [row] = await db()`insert into invites (organisation_id, email, role, project_ids, token_hash, invited_by) values
    (${ctx.organisationId}, ${email}, ${input.role}, ${input.role === "client" ? input.projectIds : null}, ${sha256(secret)}, ${ctx.userId}) returning id`;
  await sendEmail({
    to: email,
    template: "invite",
    organisationId: ctx.organisationId,
    dedupeKey: `invite:${row.id}`,
    subject: `Join ${ctx.organisation.name} on Alugence`,
    content: {
      heading: `Join ${ctx.organisation.name}`,
      intro: `You have been invited to see how AI assistants describe <strong>${esc(ctx.organisation.name)}</strong>. The invitation lasts 7 days.`,
      button: { label: "Accept invitation", url: appUrl(`/invite/${secret}`) },
    },
  });
  await audit(ctx, "member.invited", email, { role: input.role });
  return secret;
}
export async function inviteByToken(secret: string): Promise<Row | null> {
  const [row] =
    await db()`select i.*, o.name as organisation from invites i join organisations o on o.id = i.organisation_id where token_hash = ${sha256(secret)} and accepted_at is null and expires_at > now()`;
  return row ?? null;
}
export async function acceptInvite(user: { id: string; email: string }, secret: string): Promise<string> {
  return asService(async (tx) => {
    const [i] = await tx`select * from invites where token_hash = ${sha256(secret)} and accepted_at is null and expires_at > now() for update`;
    if (!i) throw notFound("That invitation");
    if (i.email !== user.email.toLowerCase()) throw forbidden(`This invitation was sent to ${i.email}. Sign in with that address to accept it.`);
    await tx`insert into members (organisation_id, user_id, role, project_ids) values (${i.organisation_id}, ${user.id}, ${i.role}, ${i.project_ids}) on conflict do nothing`;
    await tx`update invites set accepted_at = now() where id = ${i.id}`;
    await tx`insert into audit_log (organisation_id, user_id, action, target) values (${i.organisation_id}, ${user.id}, 'member.joined', ${user.email})`;
    return i.organisation_id as string;
  });
}
export async function revokeInvite(ctx: OrgCtx, id: string): Promise<void> {
  assertAdmin(ctx);
  await db()`delete from invites where id = ${id} and organisation_id = ${ctx.organisationId}`;
  await audit(ctx, "invite.revoked", id);
}
/** Runs as the person, so the database's own rules about owners apply. */
export async function changeMember(ctx: OrgCtx, memberId: string, role: string | null): Promise<void> {
  assertAdmin(ctx);
  const unlocked = { ...ctx, access: { ...ctx.access, level: "full" as const } };
  try {
    await write(unlocked, async (tx) => {
      const rows = role
        ? await tx`update members set role = ${role}, project_ids = null where id = ${memberId} and organisation_id = ${ctx.organisationId} returning id`
        : await tx`delete from members where id = ${memberId} and organisation_id = ${ctx.organisationId} returning id`;
      if (!rows.length) throw notFound("That person");
    });
  } catch (e) {
    if (/at least one owner|Only an owner/.test(String(e))) throw new UserError((e as Error).message.concat("."));
    throw e;
  }
  await audit(ctx, role ? "member.role_changed" : "member.removed", memberId, { role });
}

// ---------- API keys ----------
export const apiKeys = (ctx: OrgCtx) =>
  read(
    ctx,
    (tx) => tx`select id, name, prefix, scopes, project_ids, created_at, last_used_at from api_keys where organisation_id = ${ctx.organisationId} and revoked_at is null order by created_at desc`,
  );
export async function createApiKey(ctx: OrgCtx, input: { name: string; canWrite: boolean; projectIds: string[] | null }): Promise<string> {
  assertAdmin(ctx);
  assertCanWrite(ctx);
  const secret = token("alk");
  await db()`insert into api_keys (organisation_id, name, prefix, key_hash, scopes, project_ids, created_by) values
    (${ctx.organisationId}, ${input.name.slice(0, 80) || "API key"}, ${secret.slice(0, 10)}, ${sha256(secret)}, ${input.canWrite ? ["read", "write"] : ["read"]}, ${input.projectIds?.length ? input.projectIds : null}, ${ctx.userId})`;
  await audit(ctx, "api_key.created", input.name);
  return secret;
}
export async function revokeApiKey(ctx: OrgCtx, id: string): Promise<void> {
  assertAdmin(ctx);
  await db()`update api_keys set revoked_at = now() where id = ${id} and organisation_id = ${ctx.organisationId}`;
  await audit(ctx, "api_key.revoked", id);
}
export const auditLog = (ctx: OrgCtx, limit = 200) =>
  read(ctx, (tx) => tx`select a.*, p.email from audit_log a left join profiles p on p.id = a.user_id where a.organisation_id = ${ctx.organisationId} order by a.id desc limit ${limit}`);
export { type CreditAction, PLAN_IDS };
