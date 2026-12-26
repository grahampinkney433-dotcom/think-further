import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { contentStep, saveDraft } from "@/app/actions/act";
import { link } from "@/components/data";
import { Editor } from "@/components/editor";
import { ActionForm, Copy, Submit } from "@/components/form";
import { Badge, Card, Field, Input, More, Notice, PageHeader, Select, Stack, TextLink } from "@/components/ui";
import { comingSoon } from "@/lib/features";
import { ago, dateTime } from "@/lib/format";
import { splitTitle, toHtml } from "@/lib/markdown";
import { requireProject } from "@/services/auth";
import { brandKit } from "@/services/brandkit";
import { contentItem, type Issue, KINDS, type Kind, STATUS, type Stored, versions } from "@/services/content";
import { places } from "@/services/publish";

export const metadata: Metadata = { title: "Edit content" };
export const maxDuration = 300;
const ISSUE: Record<Issue["kind"], (t: string) => string> = {
  banned: (t) => `“${t}” is on your list of phrases never to use.`,
  figure: (t) => `“${t}” is not in your facts or sources. Check it is true.`,
  missing: (t) => `Fill in: ${t}`,
};
export default async function EditContent({ params }: { params: Promise<{ projectId: string; contentId: string }> }) {
  const { projectId, contentId } = await params;
  const { ctx } = await requireProject(projectId);
  const c = await contentItem(ctx, contentId).catch(() => notFound());
  const [kit, old, to] = await Promise.all([brandKit(ctx), versions(ctx, contentId), places(ctx)]);
  const can = ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only";
  const b = c.brief as Partial<Stored>;
  const issues = c.brand_issues as Issue[];
  const headings = [...String(c.body).matchAll(/^#{1,4}\s+(.+)$/gm)].map((m) => m[1].trim());
  const step = contentStep.bind(null, projectId, contentId);
  const html = toHtml(splitTitle(c.body, c.title).body);
  return (
    <>
      <PageHeader eyebrow={KINDS[c.kind as Kind]} title={c.title} intro={<TextLink href={`/p/${projectId}/content`}>All content</TextLink>}>
        <Badge tone={["approved", "published"].includes(c.status) ? "good" : "neutral"}>{STATUS[c.status as "draft"]}</Badge>
      </PageHeader>
      <Stack className="space-y-6">
        {issues.length > 0 && (
          <Notice tone="warn" title={`${issues.length} ${issues.length === 1 ? "thing" : "things"} to check before this goes out`}>
            <ul className="list-disc pl-5">
              {issues.map((i) => (
                <li key={i.kind + i.text}>{ISSUE[i.kind](i.text)}</li>
              ))}
            </ul>
          </Notice>
        )}
        <Editor
          key={String(c.updated_at)}
          title={c.title}
          body={c.body}
          terms={b.research?.terms ?? []}
          questions={b.research?.questions ?? []}
          answers={b.research?.answers ?? 0}
          banned={kit?.banned_phrases ?? []}
          locked={!can}
          save={saveDraft.bind(null, projectId, contentId)}
        />
        {can && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title="Next step">
              <ActionForm action={step} className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {c.kind === "brief" && (
                    <Submit name="do" value="article" pending="Writing. This can take a minute or two…">
                      Write the article (12 credits)
                    </Submit>
                  )}
                  {c.status === "draft" && (
                    <Submit variant="secondary" name="do" value="review">
                      Ask for a review
                    </Submit>
                  )}
                  {["draft", "review"].includes(c.status) && c.kind !== "brief" && (
                    <Submit name="do" value="approved">
                      Approve
                    </Submit>
                  )}
                  {c.status !== "draft" && (
                    <Submit variant="secondary" name="do" value="draft">
                      Back to draft
                    </Submit>
                  )}
                  <Submit variant="quiet" name="do" value="delete" confirm="Delete this and all its versions?">
                    Delete
                  </Submit>
                </div>
              </ActionForm>
              {c.reviewed_at && (
                <p className="mt-3 text-sm text-muted">
                  Approved by {c.reviewer ?? "a teammate"} {ago(c.reviewed_at)}.
                </p>
              )}
            </Card>
            {c.kind !== "brief" && (
              <Card title="Send it" note="We save it as a draft on your site. You publish it there.">
                {to.length ? (
                  <ActionForm
                    action={step}
                    render={(s) =>
                      s?.data?.url && (
                        <a href={s.data.url} className="text-link underline">
                          Open the draft
                        </a>
                      )
                    }
                    className="flex flex-wrap items-end gap-3"
                  >
                    <Field label="Where to" name="to">
                      <Select name="to" options={to.map((x) => ({ value: x.id, label: `${x.name}${x.account ? ` (${x.account})` : ""}` }))} />
                    </Field>
                    <Submit name="do" value="send" pending="Sending…">
                      Send as a draft
                    </Submit>
                  </ActionForm>
                ) : (
                  <p className="text-muted">
                    {comingSoon("wordpress") ? (
                      "Sending drafts to WordPress, Shopify, Webflow and Google Docs is coming soon. For now, copy the text below."
                    ) : (
                      <>
                        <TextLink href={`/p/${projectId}/settings/integrations#wordpress`}>Connect WordPress, Shopify, Webflow or Google Docs</TextLink>, or copy the text below.
                      </>
                    )}
                  </p>
                )}
                {c.published.length > 0 && (
                  <ul className="mt-4 space-y-1 text-sm">
                    {c.published.map((x: { to: string; url: string; at: string }) => (
                      <li key={x.at}>
                        <a href={x.url} className="text-link underline">
                          {x.to}
                        </a>
                        , {dateTime(x.at)}
                      </li>
                    ))}
                  </ul>
                )}
                {c.status === "published" && (
                  <p className="mt-3 text-sm">
                    Once it is live,{" "}
                    <TextLink href={link(`/p/${projectId}/actions`, { view: "changes", title: `Published “${c.title}”`, prompts: (c.prompt_ids as string[]).join(",") })}>
                      test whether it worked
                    </TextLink>
                    .
                  </p>
                )}
                <div className="mt-4 flex gap-2">
                  <Copy text={c.body} label="Copy text" />
                  <Copy text={html} label="Copy HTML" />
                </div>
              </Card>
            )}
            {headings.length > 0 && c.kind !== "brief" && (
              <Card title="Write one section again" note="3 credits. Save your changes first. The version you have now is kept.">
                <ActionForm action={step} className="space-y-3">
                  <Field label="Section" name="heading">
                    <Select name="heading" options={headings} />
                  </Field>
                  <Field label="What should change?" name="ask">
                    <Input name="ask" maxLength={500} placeholder="Shorter, and mention free postage" />
                  </Field>
                  <Submit variant="secondary" name="do" value="section" pending="Writing…">
                    Write it again
                  </Submit>
                </ActionForm>
              </Card>
            )}
            {old.length > 0 && (
              <Card title="Earlier versions">
                <ul className="space-y-2">
                  {old.slice(0, 10).map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm">
                        {dateTime(v.created_at)}{" "}
                        <span className="text-muted">
                          {v.by ? `by ${v.by}. ` : ""}
                          {v.note}
                        </span>
                      </span>
                      <ActionForm action={step}>
                        <input type="hidden" name="version" value={String(v.id)} />
                        <Submit small variant="quiet" name="do" value="restore" confirm="Go back to this version? The current one is kept.">
                          Go back to this
                        </Submit>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        )}
        <Card title="Preview">
          {/* Cleaned by toHtml: no scripts, styles or unsafe links can get through. */}
          <div className="prose-answer max-w-2xl" dangerouslySetInnerHTML={{ __html: html }} />
        </Card>
        {((b.changes?.length ?? 0) > 0 || (b.sourceUrls?.length ?? 0) > 0) && (
          <More summary="What this is based on">
            <Stack>
              {b.changes && b.changes.length > 0 && (
                <ul className="list-disc pl-5">
                  {b.changes.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              )}
              {b.sourceUrls?.map((u) => (
                <a key={u} href={u} rel="noopener noreferrer nofollow" className="block break-all text-link underline">
                  {u}
                </a>
              ))}
            </Stack>
          </More>
        )}
      </Stack>
    </>
  );
}
