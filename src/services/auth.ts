import { notFound as pageNotFound, redirect } from "next/navigation";
import { cache } from "react";
import { asUser, db, type Row } from "@/lib/db";
import { optional } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { authClient } from "@/lib/supabase";
import { type Ctx, type OrgCtx, orgContext, projectContext } from "./context";

export type CurrentUser = { id: string; email: string; name: string | null; homeRole: "owner" | "marketer" | "agency" | "ecommerce"; sso: boolean; isPlatformAdmin: boolean };

/** Who is signed in, checked with the auth server once per request. */
export const currentUser = cache(async (): Promise<CurrentUser | null> => {
  const { data } = await (await authClient()).auth.getUser();
  const u = data.user;
  if (!u?.email || !(u.email_confirmed_at ?? u.confirmed_at)) return null;
  const email = u.email.toLowerCase();
  const name = (u.user_metadata?.full_name ?? u.user_metadata?.name ?? null) as string | null;
  const [p] = await db()`insert into profiles (id, email, name) values (${u.id}, ${email}, ${name})
    on conflict (id) do update set email = excluded.email returning name, home_role, is_platform_admin`;
  const admins = (optional("PLATFORM_ADMIN_EMAILS") ?? "")
    .toLowerCase()
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  return { id: u.id, email, name: p.name, homeRole: p.home_role, sso: String(u.app_metadata?.provider ?? "").startsWith("sso"), isPlatformAdmin: p.is_platform_admin || admins.includes(email) };
});

export async function requireUser(next = "/start"): Promise<CurrentUser> {
  return (await currentUser()) ?? redirect(`/login?next=${encodeURIComponent(next)}`);
}

/** When a workspace requires single sign-on, only owners may still use a password, so nobody is locked out. */
function checkSso(user: CurrentUser, ctx: OrgCtx) {
  if (ctx.organisation.sso_required && !user.sso && ctx.role !== "owner") redirect("/login?problem=sso");
}
/** Someone else's workspace looks exactly like one that does not exist. */
async function orNotFound<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof UserError && e.status === 404) pageNotFound();
    throw e;
  }
}
export const requireOrg = cache(async (organisationId: string): Promise<{ user: CurrentUser; ctx: OrgCtx }> => {
  const user = await requireUser(`/o/${organisationId}/billing`);
  if (!isUuid(organisationId)) pageNotFound();
  const ctx = await orNotFound(orgContext(user.id, organisationId));
  checkSso(user, ctx);
  return { user, ctx };
});
export const requireProject = cache(async (projectId: string): Promise<{ user: CurrentUser; ctx: Ctx }> => {
  const user = await requireUser(`/p/${projectId}`);
  if (!isUuid(projectId)) pageNotFound();
  const ctx = await orNotFound(projectContext(user.id, projectId));
  checkSso(user, ctx);
  return { user, ctx };
});
export async function requirePlatformAdmin(): Promise<CurrentUser> {
  const user = await requireUser("/admin");
  if (!user.isPlatformAdmin) pageNotFound();
  return user;
}
export const isUuid = (v: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export type Workspace = { id: string; name: string; role: string; is_demo: boolean; projects: { id: string; name: string; domain: string; kind: string }[] };
export const workspacesOf = cache(async (userId: string): Promise<Workspace[]> => {
  const rows = await asUser(
    userId,
    (tx) => tx`select o.id, o.name, o.is_demo, coalesce(m.role, 'viewer') as role,
      coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name, 'domain', p.domain, 'kind', p.kind) order by p.created_at) from projects p where p.organisation_id = o.id and p.archived_at is null), '[]') as projects
    from organisations o left join members m on m.organisation_id = o.id and m.user_id = ${userId} where m.id is not null or o.is_demo order by o.is_demo, o.created_at`,
  );
  return rows as unknown as Workspace[];
});
export async function updateProfile(userId: string, input: { name: string; homeRole: string }): Promise<void> {
  await asUser(userId, (tx) => tx`update profiles set name = ${input.name.slice(0, 120)}, home_role = ${input.homeRole} where id = ${userId}`);
}
export type { Row };
