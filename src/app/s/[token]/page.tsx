import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import type { CSSProperties, ReactNode } from "react";
import "@/app/report-fonts.css";
import { unlock } from "@/app/actions/report";
import { Blocks } from "@/components/block";
import { Filters } from "@/components/data";
import { ActionForm, Submit } from "@/components/form";
import { Card, Field, Input } from "@/components/ui";
import { appUrl } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { ago, date } from "@/lib/format";
import { brandingFor } from "@/services/branding";
import { blocksFor, dashboard, dashboardFilter } from "@/services/dashboards";
import { facets, lastUpdated } from "@/services/measure";
import { countView, openShare } from "@/services/shares";

// The address is the key, so it must not leak through search engines or the referrer header.
export const metadata: Metadata = { title: { absolute: "Shared report" }, robots: { index: false, follow: false }, referrer: "no-referrer" };

const Plain = ({ title, children }: { title: string; children: ReactNode }) => (
  <main id="main" className="mx-auto max-w-md px-4 py-24">
    <Card title={title}>{children}</Card>
  </main>
);
export default async function Shared({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string>> }) {
  const { token } = await params;
  const h = (await headers()).get("host")?.split(":")[0].toLowerCase() ?? "";
  const own = new URL(appUrl()).hostname;
  const s = await openShare(token, (await cookies()).get("share_pass")?.value, h === own || h === "localhost" || h === "127.0.0.1" || h.endsWith(".vercel.app") ? null : h);
  if (s.state === "missing") return <Plain title="This link does not work">It may have been switched off. Ask the person who sent it for a new one.</Plain>;
  if (s.state === "expired") return <Plain title="This link has ended">Ask the person who sent it for a new one.</Plain>;
  if (s.state === "locked")
    return (
      <Plain title="This report has a password">
        <ActionForm action={unlock.bind(null, token)} className="space-y-4">
          <Field label="Password" name="password">
            <Input name="password" type="password" required autoComplete="off" />
          </Field>
          <Submit>Open the report</Submit>
        </ActionForm>
      </Plain>
    );
  const { ctx, share } = s;
  try {
    const d = await dashboard(ctx, share.dashboard_id);
    const q = await searchParams;
    const f = dashboardFilter(Object.keys(q).length ? { ...d.config, filter: {} } : d.config, q);
    const [look, blocks, fc, at] = await Promise.all([brandingFor(ctx), blocksFor(ctx, f, d.config.widgets, share.show_revenue), facets(ctx), lastUpdated(ctx)]);
    await countView(share.id);
    const style = {
      "--color-series-1": look.accent,
      "--color-beam": look.accent,
      "--color-beam-soft": "var(--color-sunk)",
      "--color-link": look.ink,
      "--font-display": `"${look.headingFont}", sans-serif`,
      fontFamily: `"${look.bodyFont}", sans-serif`,
    } as CSSProperties;
    return (
      <div className="min-h-dvh bg-page text-text" style={style}>
        <header style={{ background: look.primary, color: look.onPrimary }}>
          <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-4 px-4 py-6">
            <div>
              {look.logo ? (
                <img src={look.logo} alt={look.name} className="h-12 w-auto max-w-56 rounded-control bg-white object-contain p-2" />
              ) : (
                <p className="font-display text-lg font-semibold">{look.name}</p>
              )}
              <h1 className="mt-5 text-3xl text-inherit">{d.name}</h1>
              <p className="mt-1">
                {ctx.project.name}. {date(f.from)} to {date(f.to)}
              </p>
            </div>
            <p className="text-sm">{at ? `Last updated ${ago(at)}` : ""}</p>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 py-6">
          <Filters filter={f} engines={ctx.project.engines} facets={fc} />
          <Blocks blocks={blocks} />
          <footer className="mt-10 border-t border-line py-6 text-sm text-muted">
            <p>Observed means measured directly. Declared means a customer said so. Estimated means worked out from a model. The three are never added together.</p>
            {look.poweredBy && (
              <p className="mt-2">
                Powered by{" "}
                <a href="https://alugence.ai" className="underline">
                  Alugence
                </a>
              </p>
            )}
          </footer>
        </main>
      </div>
    );
  } catch (e) {
    if (e instanceof UserError) return <Plain title="This report is not available">The account it belongs to is not active at the moment.</Plain>;
    throw e;
  }
}
