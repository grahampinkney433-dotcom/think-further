import { db, type Row } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { ProviderError } from "@/lib/http";
import { log } from "@/lib/log";
import { connector } from "@/providers/integrations";
import { type Ctx, read, write } from "./context";
import { connectionFor } from "./integrations";
import { verifyFix } from "./site";

export const TASK_STATUS = { todo: "To do", doing: "Doing", done: "Done" } as const;
export type TaskStatus = keyof typeof TASK_STATUS;
export const tasks = (ctx: Ctx) =>
  read(
    ctx,
    (
      tx,
    ) => tx`select t.*, t.due_on::text as due_on, coalesce(p.name, p.email) as owner, coalesce(d.name, d.email) as done_by, r.area, r.evidence->'prompts' as prompts, r.key as rec_key, i.url as issue_url, i.status as issue_status
      from tasks t left join profiles p on p.id = t.owner_id left join profiles d on d.id = t.completed_by left join recommendations r on r.id = t.recommendation_id left join audit_issues i on i.id = t.issue_id
      where t.project_id = ${ctx.projectId} and (t.status <> 'done' or t.completed_at > now() - interval '90 days') order by t.due_on nulls last, t.created_at limit 500`,
  );
/** People who can be given a task: members who can see this project. */
export const owners = async (ctx: Ctx): Promise<Row[]> =>
  read(
    ctx,
    (tx) =>
      tx`select m.user_id as id, coalesce(nullif(p.name, ''), p.email) as name from members m join profiles p on p.id = m.user_id where m.organisation_id = ${ctx.organisationId} and m.role in ('owner','admin','editor') and (m.project_ids is null or ${ctx.projectId}::uuid = any(m.project_ids)) order by 2`,
  );
export type TaskInput = { title: string; detail?: string; ownerId?: string | null; dueOn?: string | null; recommendationId?: string | null; issueId?: string | null; correctionId?: string | null };
async function checked(ctx: Ctx, i: Pick<TaskInput, "ownerId" | "dueOn">): Promise<{ owner_id: string | null; due_on: string | null }> {
  if (i.dueOn && !/^\d{4}-\d\d-\d\d$/.test(i.dueOn)) throw new UserError("Choose a due date from the calendar.");
  if (i.ownerId && !(await owners(ctx)).some((o) => o.id === i.ownerId)) throw new UserError("Choose someone from your team.");
  return { owner_id: i.ownerId || null, due_on: i.dueOn || null };
}
export async function addTask(ctx: Ctx, i: TaskInput): Promise<string> {
  const title = i.title.trim().slice(0, 200);
  if (!title) throw new UserError("Say what needs doing.");
  const who = await checked(ctx, i);
  return write(ctx, async (tx) => {
    const link = i.recommendationId ? tx`recommendation_id = ${i.recommendationId}` : i.issueId ? tx`issue_id = ${i.issueId}` : i.correctionId ? tx`correction_id = ${i.correctionId}` : null;
    if (link) {
      const [same] = await tx`select id from tasks where project_id = ${ctx.projectId} and status <> 'done' and ${link}`;
      if (same) return same.id as string;
    }
    const [t] =
      await tx`insert into tasks ${tx({ organisation_id: ctx.organisationId, project_id: ctx.projectId, title, detail: i.detail?.slice(0, 4000) ?? null, recommendation_id: i.recommendationId ?? null, issue_id: i.issueId ?? null, correction_id: i.correctionId ?? null, created_by: ctx.userId, ...who })} returning id`;
    if (i.recommendationId) await tx`update recommendations set status = 'planned', updated_at = now() where id = ${i.recommendationId} and project_id = ${ctx.projectId} and status = 'open'`;
    return t.id as string;
  });
}
export async function editTask(ctx: Ctx, id: string, i: { title: string; detail: string; ownerId: string | null; dueOn: string | null }): Promise<void> {
  const who = await checked(ctx, i);
  await write(ctx, (tx) => tx`update tasks set ${tx({ title: i.title.trim().slice(0, 200) || "Task", detail: i.detail.slice(0, 4000), ...who })} where id = ${id} and project_id = ${ctx.projectId}`);
}
/** Finishing needs proof: a link or a short note. When the task came from a site issue we read the page again and say what we found. */
export async function moveTask(ctx: Ctx, id: string, status: string, proof?: string): Promise<{ note?: string }> {
  if (!(status in TASK_STATUS)) throw new UserError("Choose a status.");
  const [t] = await read(ctx, (tx) => tx`select * from tasks where id = ${id} and project_id = ${ctx.projectId}`);
  if (!t) throw new UserError("That task was not found.", 404);
  if (status !== "done") {
    await write(ctx, (tx) => tx`update tasks set status = ${status}, completed_at = null, completed_by = null where id = ${id}`);
    if (t.recommendation_id) await write(ctx, (tx) => tx`update recommendations set status = 'planned', updated_at = now() where id = ${t.recommendation_id} and status = 'done'`);
    return {};
  }
  let note: string | undefined;
  let evidence = proof?.trim().slice(0, 1000) ?? "";
  if (t.issue_id) {
    const r = await verifyFix(ctx, t.issue_id);
    if (!r.fixed) throw new UserError(`We read the page again and this is not fixed yet: ${r.found}`);
    note = `We read the page again and it is fixed: ${r.found}`;
    evidence = [evidence, note].filter(Boolean).join("\n");
  }
  if (!evidence) throw new UserError("Add a link or a short note that shows it is done.");
  await write(ctx, async (tx) => {
    await tx`update tasks set status = 'done', proof = ${evidence}, completed_at = now(), completed_by = ${ctx.userId} where id = ${id}`;
    if (t.recommendation_id) await tx`update recommendations set status = 'done', updated_at = now() where id = ${t.recommendation_id}`;
    if (t.correction_id) await tx`update corrections set status = 'waiting', updated_at = now() where id = ${t.correction_id} and status in ('open','sent')`;
  });
  return { note };
}
export const removeTask = (ctx: Ctx, id: string) =>
  write(ctx, async (tx) => {
    const [t] = await tx`delete from tasks where id = ${id} and project_id = ${ctx.projectId} returning recommendation_id, status`;
    if (t?.recommendation_id && t.status !== "done") await tx`update recommendations set status = 'open', updated_at = now() where id = ${t.recommendation_id}`;
  });
export async function sendToTrello(ctx: Ctx, ids: string[]): Promise<number> {
  const rows = await read(
    ctx,
    (tx) =>
      tx`select id, title, detail, due_on::text as due_on from tasks where project_id = ${ctx.projectId} and trello_url is null and status <> 'done' ${ids.length ? tx`and id = any(${ids}::uuid[])` : tx``} order by created_at limit 50`,
  );
  if (!rows.length) throw new UserError("There are no new tasks to send.");
  const { row, creds } = await connectionFor(ctx, "trello");
  if (!row.account_id) throw new UserError("Choose a Trello list first. You can do that in Settings, Connections.");
  let n = 0;
  for (const t of rows) {
    try {
      const card = await connector("trello")?.addTask?.({ creds, accountId: row.account_id, task: { title: t.title, detail: t.detail ?? "", due: t.due_on } });
      if (!card) break;
      await db()`update tasks set trello_url = ${card.url} where id = ${t.id}`;
      n++;
    } catch (e) {
      log("warn", "trello.failed", { reason: (e as Error).message });
      if (n === 0)
        throw new UserError(
          e instanceof ProviderError && [401, 403].includes(e.status) ? "Trello no longer lets us in. Please connect it again." : "Trello did not accept the tasks. Please try again.",
        );
      break;
    }
  }
  return n;
}
