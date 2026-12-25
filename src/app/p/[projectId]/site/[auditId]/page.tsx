import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge, Card, PageHeader, Stack, TextLink } from "@/components/ui";
import { dateTime, number } from "@/lib/format";
import { AREAS, type Area, type CheckResult } from "@/lib/page-checks";
import { requireProject } from "@/services/auth";
import { auditWithPages } from "@/services/site";

export const metadata: Metadata = { title: "Page check" };
export default async function PageCheck({ params, searchParams }: { params: Promise<{ projectId: string; auditId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId, auditId } = await params;
  const [{ ctx }, q] = await Promise.all([requireProject(projectId), searchParams]);
  const got = await auditWithPages(ctx, auditId);
  const p = got?.pages.find((x) => !q.page || String(x.id) === q.page);
  if (!got || !p) notFound();
  const checks = p.checks as CheckResult[];
  return (
    <>
      <PageHeader eyebrow="Page check" title={p.title || p.url} intro={<TextLink href={`/p/${projectId}/site`}>Back to your site</TextLink>}>
        <p className="font-display text-4xl font-semibold text-beam">
          {p.score}
          <span className="text-base text-muted"> / 100</span>
        </p>
      </PageHeader>
      <p className="mb-5 break-all text-muted">
        <a href={p.url} rel="noopener noreferrer nofollow" className="text-link underline">
          {p.url}
        </a>{" "}
        · {number(p.words)} words AI can read · checked {dateTime(p.fetched_at)}
      </p>
      <Stack>
        {(Object.keys(AREAS) as Area[]).map((area) => {
          const list = checks.filter((c) => c.area === area);
          const bad = list.filter((c) => c.result !== "pass").length;
          return list.length ? (
            <Card key={area} title={AREAS[area]} action={<Badge tone={bad ? "warn" : "good"}>{bad ? `${bad} to fix` : "All good"}</Badge>}>
              <ul className="divide-y divide-line">
                {list.map((c) => (
                  <li key={c.id} className="flex items-start gap-3 py-2.5">
                    <Badge tone={{ pass: "good", warn: "warn", fail: "bad" }[c.result] as "good"}>{{ pass: "Pass", warn: "Improve", fail: "Fix" }[c.result]}</Badge>
                    <div className="min-w-0">
                      <p className="font-medium">{c.label}</p>
                      <p className="break-words text-sm text-muted">{c.found}</p>
                      {c.fix && <p className="mt-1 text-sm">{c.fix}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null;
        })}
        <p className="text-sm text-muted">
          Serious checks count three times as much as minor ones. A pass earns full marks and “improve” earns half. Checks that do not fit this kind of page are left out.
        </p>
      </Stack>
    </>
  );
}
