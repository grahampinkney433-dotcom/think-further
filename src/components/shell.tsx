import { headers } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { setTheme, signOut } from "@/app/actions/auth";
import { helpFor } from "@/lib/help";
import type { CurrentUser, Workspace } from "@/services/auth";
import type { OrgCtx } from "@/services/context";
import { snapshotLinkOf } from "@/services/snapshots";
import { Lockup } from "./brand";
import { Button, ButtonLink, cx, Notice } from "./ui";

export const NAV = [
  ["", "Home"],
  ["visibility", "Visibility"],
  ["prompts", "Prompts"],
  ["sources", "Sources"],
  ["revenue", "Revenue"],
  ["actions", "Actions"],
  ["content", "Content"],
  ["site", "Site"],
  ["products", "Products"],
  ["reports", "Reports"],
  ["settings", "Settings"],
] as const;
const ORG_NAV = [
  ["overview", "Overview"],
  ["billing", "Plan and billing"],
  ["team", "Team"],
  ["settings", "Workspace settings"],
  ["activity", "Activity"],
] as const;

function Links({ base, items, path }: { base: string; items: readonly (readonly [string, string])[]; path: string }) {
  return (
    <ul className="space-y-0.5">
      {items.map(([slug, label]) => {
        const href = slug ? `${base}/${slug}` : base;
        const active = slug ? path === href || path.startsWith(`${href}/`) : path === base;
        return (
          <li key={slug}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "block rounded-control border-l-2 px-3 py-2 no-underline",
                active ? "border-beam-bright bg-ink-2 font-medium text-white" : "border-transparent text-mist hover:bg-ink-2 hover:text-white",
              )}
            >
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export async function Shell({ user, ctx, workspaces, projectId, children }: { user: CurrentUser; ctx: OrgCtx; workspaces: Workspace[]; projectId?: string; children: ReactNode }) {
  const path = (await headers()).get("x-path") ?? "";
  const here = workspaces.find((w) => w.id === ctx.organisationId);
  const project = here?.projects.find((p) => p.id === projectId);
  const nav = (
    <nav aria-label="Main" className="space-y-6">
      {projectId ? <Links base={`/p/${projectId}`} items={NAV} path={path} /> : <Links base={`/o/${ctx.organisationId}`} items={ORG_NAV} path={path} />}
    </nav>
  );
  const switcher = (
    <details className="relative">
      <summary className="flex items-center justify-between gap-2 rounded-control border border-control px-3 py-2 text-left">
        <span className="min-w-0">
          <span className="block truncate font-medium text-white">{project?.name ?? here?.name}</span>
          <span className="block truncate text-sm text-mist">{project?.domain ?? "Workspace"}</span>
        </span>
        <span aria-hidden="true">⌄</span>
      </summary>
      <div className="absolute inset-x-0 z-40 mt-1 max-h-96 overflow-auto rounded-control border border-control bg-ink p-2">
        {workspaces.map((w) => (
          <div key={w.id} className="mb-2">
            <p className="px-2 py-1 text-sm text-mist">
              {w.name}
              {w.is_demo && " (demo)"}
            </p>
            {w.projects.map((p) => (
              <Link key={p.id} href={`/p/${p.id}`} className="block truncate rounded-control px-2 py-1.5 text-white no-underline hover:bg-ink-2">
                {p.name}
                {p.kind === "pitch" && <span className="text-sm text-mist"> · pitch</span>}
              </Link>
            ))}
            {w.role !== "client" && (
              <Link href={`/o/${w.id}/overview`} className="block rounded-control px-2 py-1.5 text-sm text-mist hover:text-white">
                Workspace, team and billing
              </Link>
            )}
          </div>
        ))}
      </div>
    </details>
  );
  const foot = (
    <div className="space-y-3 text-sm">
      <div className="flex gap-3 text-mist">
        <Link href="/docs" className="hover:text-white">
          Help
        </Link>
        <Link href="/account" className="hover:text-white">
          Account
        </Link>
        {user.isPlatformAdmin && (
          <Link href="/admin" className="hover:text-white">
            Admin
          </Link>
        )}
      </div>
      <form action={setTheme} className="flex gap-1" aria-label="Colour theme">
        {[
          ["", "Auto"],
          ["light", "Light"],
          ["dark", "Dark"],
        ].map(([v, l]) => (
          <button key={v} type="submit" name="theme" value={v} className="rounded-control border border-control px-2 py-1 text-mist hover:text-white">
            {l}
          </button>
        ))}
      </form>
      <form action={signOut}>
        <button type="submit" className="text-mist underline hover:text-white">
          Log out
        </button>
      </form>
    </div>
  );
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="on-ink no-print hidden bg-ink text-mist lg:block">
        <div className="sticky top-0 flex h-dvh flex-col gap-6 overflow-y-auto p-4">
          <Link href="/start" className="text-white no-underline">
            <Lockup on="dark" height={30} />
          </Link>
          {switcher}
          <div className="flex-1">{nav}</div>
          {foot}
        </div>
      </aside>
      <details className="on-ink no-print bg-ink text-mist lg:hidden">
        <summary className="flex items-center justify-between p-4 text-white">
          <Lockup on="dark" height={28} />
          <span className="rounded-control border border-control px-3 py-1.5">Menu</span>
        </summary>
        <div className="space-y-5 p-4 pt-0">
          {switcher}
          {nav}
          {foot}
        </div>
      </details>
      <div className="min-w-0">
        {ctx.organisation.is_demo && <Banner tone="beam">Demo workspace. Fernbrook Coffee is made up, and so is every number here.</Banner>}
        {!ctx.organisation.is_demo && ctx.access.reason && ctx.access.level !== "locked" && (
          <Banner tone="warn">
            {ctx.access.reason}{" "}
            <Link href={`/o/${ctx.organisationId}/billing`} className="underline">
              Go to billing
            </Link>
          </Banner>
        )}
        <main id="main" className="mx-auto max-w-[1240px] p-4 pb-24 sm:p-8">
          <p className="no-print -mt-1 mb-3 text-right text-sm">
            <Link href={helpFor(path)} className="text-link underline">
              Help with this page
            </Link>
          </p>
          {children}
        </main>
        {projectId && ctx.access.level !== "locked" && (
          <aside aria-label="Assistant">
            <Link
              href={`/p/${projectId}/assistant`}
              className="no-print fixed bottom-5 right-5 z-30 rounded-full bg-ink px-5 py-3 font-medium text-white no-underline shadow-card ring-1 ring-control hover:bg-ink-2"
            >
              Ask Alugence
            </Link>
          </aside>
        )}
      </div>
    </div>
  );
}
const Banner = ({ tone, children }: { tone: "warn" | "beam"; children: ReactNode }) => (
  <aside aria-label="Notice" className={cx("no-print px-4 py-2 text-center text-sm font-medium", tone === "warn" ? "bg-warn-soft text-warn" : "bg-beam-soft text-beam")}>
    {children}
  </aside>
);

/** Shown instead of a feature when there is no live trial or plan. */
export async function Locked({ ctx }: { ctx: OrgCtx }) {
  const [snapshot, before] = [await snapshotLinkOf(ctx.organisationId), Boolean(ctx.organisation.subscription?.stripe_subscription_id)];
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <h1 className="text-3xl">{before ? "Choose a plan to see this" : "Start your trial to see this"}</h1>
      <p className="mt-3 text-muted">{ctx.access.reason}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <ButtonLink variant="volt" href={`/o/${ctx.organisationId}/billing`}>
          {before ? "See plans" : "See the free trial"}
        </ButtonLink>
        <ButtonLink variant="secondary" href={`/o/${ctx.organisationId}/settings`}>
          Export or delete data
        </ButtonLink>
        {snapshot && (
          <ButtonLink variant="secondary" href={snapshot}>
            Open your free snapshot
          </ButtonLink>
        )}
      </div>
    </div>
  );
}
export function Simple({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <>
      <header className="border-b border-line bg-card">
        <div className={cx("mx-auto flex items-center justify-between p-4", wide ? "max-w-6xl" : "max-w-3xl")}>
          <Link href="/start" className="text-text no-underline">
            <Lockup height={28} product />
          </Link>
        </div>
      </header>
      <main id="main" className={cx("mx-auto p-6 py-10", wide ? "max-w-6xl" : "max-w-3xl")}>
        {children}
      </main>
    </>
  );
}
export { Button, Notice };
