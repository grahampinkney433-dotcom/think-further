import { dropView, keepView } from "@/app/actions/report";
import type { Ctx } from "@/services/context";
import { dashboards } from "@/services/dashboards";
import { ActionForm, Submit } from "./form";
import { Input, TextLink } from "./ui";

/** Saved filters for one page. Everyone in the workspace sees them. */
export async function SavedViews({ ctx, page, query }: { ctx: Ctx; page: string; query: Record<string, string | string[] | undefined> }) {
  const list = (await dashboards(ctx, "view")).filter((v) => v.config.page === page);
  const edit = ["owner", "admin", "editor"].includes(ctx.role);
  const now = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "" && e[0] !== "page")).toString();
  const saved = list.some((v) => v.config.query === now);
  if (!list.length && (!edit || !now)) return null;
  return (
    <div className="no-print -mt-2 mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      {list.length > 0 && <span className="text-muted">Saved views:</span>}
      {list.map((v) => (
        <span key={v.id} className="inline-flex items-center gap-1">
          <TextLink href={`/p/${ctx.projectId}/${page}?${v.config.query}`}>{v.name}</TextLink>
          {edit && v.config.query === now && (
            <ActionForm action={dropView.bind(null, ctx.projectId, page, v.id)}>
              <Submit small variant="quiet">
                Remove
              </Submit>
            </ActionForm>
          )}
        </span>
      ))}
      {edit && now && !saved && (
        <details>
          <summary className="font-medium text-link">Save this view</summary>
          <ActionForm action={keepView.bind(null, ctx.projectId, page, now)} resetOnOk className="mt-2 flex flex-wrap items-end gap-2">
            <Input name="name" id="view-name" required maxLength={80} placeholder="Name" aria-label="Name for this view" className="max-w-56" />
            <Submit small>Save</Submit>
          </ActionForm>
        </details>
      )}
    </div>
  );
}
