import { db, json } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { ProviderError } from "@/lib/http";
import { splitTitle, toHtml } from "@/lib/markdown";
import { clip, plainText } from "@/lib/text";
import { CONNECTORS, connector } from "@/providers/integrations";
import { contentItem } from "./content";
import { assertCanWrite, audit, type Ctx } from "./context";
import { connectionFor, listIntegrations } from "./integrations";

export type Place = { id: string; name: string; account: string | null; ready: boolean };
/** Places this workspace can send drafts to. */
export async function places(ctx: Ctx, group: "publish" | "tasks" = "publish"): Promise<Place[]> {
  const on = await listIntegrations(ctx);
  return CONNECTORS.filter((c) => c.group === group).flatMap((c) => {
    const row = on.find((r) => r.provider === c.id);
    return row ? [{ id: c.id, name: c.name, account: row.account_name as string | null, ready: Boolean(row.account_id) }] : [];
  });
}
export const slugOf = (title: string): string =>
  title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "") || "draft";
/** Sends an approved piece as a draft. A person still has to publish it on the site itself. */
export async function publishDraft(ctx: Ctx, contentId: string, provider: string): Promise<{ url: string }> {
  assertCanWrite(ctx);
  const c = await contentItem(ctx, contentId);
  const to = connector(provider);
  if (!to?.publish) throw new UserError("Choose where to send it.");
  // A document is for working on, so it can go out early. A website draft needs approval first.
  if (provider !== "google_docs" && !["approved", "published"].includes(c.status)) throw new UserError("Approve this first, then send it to your site.");
  const { row, creds } = await connectionFor(ctx, provider);
  if (!row.account_id) throw new UserError(`Choose where in ${to.name} drafts should go. You can do that in Settings, Connections.`);
  const { title, body } = splitTitle(c.body, c.title);
  const first = body.split(/\n\s*\n/).find((p) => p.trim() && !/^[#|>*-]/.test(p.trim())) ?? "";
  const draft = { title, html: toHtml(body), summary: clip(plainText(first), 200), slug: slugOf(title), author: ctx.project.name as string };
  let sent: { id: string; url: string };
  try {
    sent = await to.publish({ creds, accountId: row.account_id, settings: row.settings, draft });
  } catch (e) {
    if (e instanceof ProviderError)
      throw new UserError(
        [401, 403].includes(e.status) ? `${to.name} did not let us save the draft. Check the connection's permissions.` : `${to.name} did not accept the draft. Please try again in a few minutes.`,
      );
    throw e;
  }
  await db()`update content_items set published = published || ${json(db(), [{ to: to.name, url: sent.url, id: sent.id, at: new Date().toISOString() }])}, status = ${provider === "google_docs" ? c.status : "published"}, updated_at = now() where id = ${contentId} and project_id = ${ctx.projectId}`;
  await audit(ctx, "content.sent", `${title} to ${to.name}`);
  return { url: sent.url };
}
