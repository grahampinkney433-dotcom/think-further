import type { Metadata } from "next";
import { link } from "@/components/data";
import { Badge, ButtonLink, EmptyState, Notice, PageHeader, Stack, Table, Td, TextLink } from "@/components/ui";
import { ago } from "@/lib/format";
import { llmReady } from "@/providers/llm";
import { requireProject } from "@/services/auth";
import { contentList, KINDS, type Kind, STATUS } from "@/services/content";

export const metadata: Metadata = { title: "Content" };
export default async function Content({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const [{ ctx }, q] = await Promise.all([requireProject(projectId), searchParams]);
  const status = q.status && q.status in STATUS ? q.status : undefined;
  const list = await contentList(ctx, status);
  const can = ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only";
  const base = `/p/${projectId}/content`;
  return (
    <>
      <PageHeader title="Content" intro="Plan, write and improve pages that answer the questions people ask AI. Nothing goes live until you publish it on your own site.">
        {can && <ButtonLink href={`${base}/new`}>Write something</ButtonLink>}
      </PageHeader>
      <Stack>
        {!llmReady("strong") && <Notice tone="warn">Writing is not switched on yet.</Notice>}
        <nav aria-label="Status" className="flex flex-wrap gap-4 text-sm">
          {[["", "All"], ...Object.entries(STATUS)].map(([k, label]) => (
            <TextLink key={k} href={link(base, { status: k })} aria-current={(status ?? "") === k ? "page" : undefined} className={(status ?? "") === k ? "font-semibold no-underline" : ""}>
              {label}
            </TextLink>
          ))}
        </nav>
        {list.length ? (
          <Table caption="Your content" head={["Title", "Kind", "Score", "Status", "To check", "Changed"]}>
            {list.map((c) => (
              <tr key={c.id}>
                <Td>
                  <TextLink href={`${base}/${c.id}`}>{c.title}</TextLink>
                  {c.target_url && <span className="block break-all text-sm text-muted">{c.target_url}</span>}
                </Td>
                <Td>{KINDS[c.kind as Kind]}</Td>
                <Td>{c.score ?? "–"}</Td>
                <Td>
                  <Badge tone={c.status === "published" || c.status === "approved" ? "good" : c.status === "review" ? "beam" : "neutral"}>{STATUS[c.status as "draft"]}</Badge>
                </Td>
                <Td>{c.brand_issues.length || "Nothing"}</Td>
                <Td className="whitespace-nowrap text-sm text-muted">{ago(c.updated_at)}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <EmptyState title="Nothing written yet" action={can ? <ButtonLink href={`${base}/new`}>Write something</ButtonLink> : undefined}>
            Start with a brief. It uses the real questions, topics and pages from your AI answers.
          </EmptyState>
        )}
      </Stack>
    </>
  );
}
