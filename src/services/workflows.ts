import { randomUUID } from "node:crypto";
import { z } from "zod";
import { enqueue } from "@/jobs/queue";
import { creditCost } from "@/lib/config";
import { db, json, type Row } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { messageOf, UserError } from "@/lib/errors";
import { isoDay } from "@/lib/format";
import { log } from "@/lib/log";
import { toHtml } from "@/lib/markdown";
import { findPersonalData } from "@/lib/pii";
import { clip } from "@/lib/text";
import { sendEmail } from "@/providers/email";
import { esc } from "@/providers/email/layout";
import { complete, LlmDeclined, systemPrompt, untrusted } from "@/providers/llm";
import { ALERTS } from "./alerts";
import { investigate, skillText } from "./assistant";
import { COST, createContent, KINDS, type Kind, voice } from "./content";
import { assertCanWrite, audit, type Ctx, read, systemContext, write } from "./context";
import { withCredits } from "./quota";
import { auditPage } from "./site";
import { addTask } from "./tasks";
import { deliver } from "./webhooks";

// ---------- what a workflow is made of ----------
const Text = (max: number) => z.string().trim().max(max);
export const Step = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("look_up"), ask: Text(1500).min(5), skill: Text(80).optional() }),
  z.object({ kind: z.literal("write"), ask: Text(1500).min(5) }),
  z.object({
    kind: z.literal("content"),
    type: z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]),
    url: Text(500).optional(),
    ask: Text(1500).optional(),
    promptIds: z.array(z.uuid()).max(12).default([]),
  }),
  z.object({ kind: z.literal("audit_page"), url: Text(500).min(3) }),
  z.object({ kind: z.literal("approve"), ask: Text(300).optional() }),
  z.object({ kind: z.literal("email"), to: z.array(z.email()).min(1).max(10), subject: Text(150).min(2) }),
  z.object({ kind: z.literal("notify") }),
  z.object({ kind: z.literal("task"), title: Text(200).min(2), ownerId: z.uuid().nullish() }),
]);
export type Step = z.infer<typeof Step>;
export const STEPS: Record<Step["kind"], { name: string; help: string }> = {
  look_up: { name: "Look something up", help: "The assistant reads your results and writes what it finds." },
  write: { name: "Write or reshape text", help: "Turns the step before into something else, such as an email or a list." },
  content: { name: "Make content", help: "A brief, article or better page, saved as a draft in Content." },
  audit_page: { name: "Check a page", help: "Runs the page check. Uses one page check, not credits." },
  approve: { name: "Wait for approval", help: "Stops until someone on the team says yes." },
  email: { name: "Send an email", help: "Sends the last result. Someone outside your team needs an approval step first." },
  notify: { name: "Tell Slack or a webhook", help: "Uses the addresses in workspace settings." },
  task: { name: "Add a task", help: "Puts the last result on your task list." },
};
export const EVENTS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(ALERTS).map(([k, a]) => [`alert:${k}`, `Alert: ${a.name}`])),
  content_approved: "A piece of content is approved",
};
export const Trigger = z.discriminatedUnion("type", [
  z.object({ type: z.literal("manual"), columns: z.array(Text(40).min(1)).max(6).default([]) }),
  z.object({ type: z.literal("schedule"), every: z.enum(["day", "week", "month"]) }),
  z.object({ type: z.literal("event"), event: z.string().refine((e) => e in EVENTS, "Choose what should start it.") }),
]);
export type Trigger = z.infer<typeof Trigger>;
export type Output = { kind: Step["kind"]; title: string; text: string; link?: string; at: string };
const MAX_STEPS = 8,
  MAX_WORKFLOWS = 30,
  MAX_ROWS = 100,
  MAX_OPEN = 300;

export const stepCredits = (s: Step): number =>
  s.kind === "look_up" ? creditCost("agent_message") : s.kind === "write" ? creditCost("workflow_step") : s.kind === "content" ? creditCost(COST[s.type]) : 0;
export const creditsFor = (steps: Step[]): number => steps.reduce((n, s) => n + stepCredits(s), 0);
export function whenText(t: Trigger): string {
  if (t.type === "manual") return "When someone runs it";
  if (t.type === "event") return `When this happens: ${EVENTS[t.event] ?? "an event"}`;
  return { day: "Every morning", week: "Every Monday morning", month: "On the 1st of each month" }[t.every];
}
/** Blanks look like {{Page}} for a column, {{result}} for the last step and {{step 1}} for an earlier one. */
export function fill(text: string, input: Record<string, string>, outputs: Output[]): string {
  return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (whole, k: string) => {
    const key = k.toLowerCase();
    if (key === "result") return outputs.at(-1)?.text ?? "";
    const n = key.match(/^step (\d+)$/);
    if (n) return outputs[Number(n[1]) - 1]?.text ?? "";
    const found = Object.keys(input).find((c) => c.toLowerCase() === key);
    return found ? input[found] : whole;
  });
}

// ---------- making one ----------
export type WorkflowInput = { name: string; kind?: "workflow" | "routine"; trigger: unknown; steps: unknown };
const teamEmails = async (ctx: Ctx): Promise<Set<string>> =>
  new Set(
    (await db()`select lower(p.email) as email from members m join profiles p on p.id = m.user_id where m.organisation_id = ${ctx.organisationId} and m.role <> 'client'`).map(
      (r) => r.email as string,
    ),
  );
async function check(ctx: Ctx, i: WorkflowInput): Promise<{ name: string; kind: "workflow" | "routine"; trigger: Trigger; steps: Step[] }> {
  const name = i.name.trim().slice(0, 100);
  if (!name) throw new UserError("Give it a name.");
  const trigger = Trigger.safeParse(i.trigger);
  if (!trigger.success) throw new UserError("Choose what starts it.");
  const steps = z.array(Step).safeParse(i.steps);
  if (!steps.success) {
    const at = steps.error.issues[0];
    throw new UserError(
      typeof at.path[0] === "number" ? `Step ${at.path[0] + 1} is not finished. ${at.path.includes("to") ? "Enter full email addresses." : "Fill in every box."}` : "Add at least one step.",
    );
  }
  const list = steps.data;
  if (!list.length) throw new UserError("Add at least one step.");
  if (list.length > MAX_STEPS) throw new UserError(`Use ${MAX_STEPS} steps or fewer.`);
  if (list[0].kind === "approve") throw new UserError("An approval needs something to approve. Put another step first.");
  const personal = findPersonalData(list.map((s) => ("ask" in s ? (s.ask ?? "") : "")).join(" "));
  if (personal) throw new UserError(`Please take out ${personal}. We do not send personal details to the writing model.`);
  const team = await teamEmails(ctx);
  let approved = false;
  for (const [n, s] of list.entries()) {
    if (s.kind === "approve") approved = true;
    // Anything made after the approval has not been seen by anyone yet.
    else if (["look_up", "write", "content"].includes(s.kind)) approved = false;
    if (s.kind === "email" && !approved) {
      const outside = s.to.find((e) => !team.has(e.toLowerCase()));
      if (outside) throw new UserError(`${outside} is not on your team. Add “Wait for approval” just before step ${n + 1}, so a person reads it first.`);
    }
    if (s.kind === "content" && !s.promptIds.length && !s.url) throw new UserError(`Step ${n + 1} needs a prompt or a page to work from.`);
  }
  const columns = trigger.data.type === "manual" ? trigger.data.columns.map((c) => c.toLowerCase()) : ["event", "detail", "link"];
  for (const [n, s] of list.entries())
    for (const m of JSON.stringify(s).matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
      const k = m[1].toLowerCase();
      const back = k.match(/^step (\d+)$/);
      if (back ? Number(back[1]) < 1 || Number(back[1]) > n : k !== "result" && !columns.includes(k)) throw new UserError(`Step ${n + 1} uses {{${m[1]}}}, which is not a column or an earlier step.`);
    }
  return { name, kind: i.kind ?? "workflow", trigger: trigger.data, steps: list };
}
export async function saveWorkflow(ctx: Ctx, i: WorkflowInput, id?: string): Promise<string> {
  assertCanWrite(ctx);
  const w = await check(ctx, i);
  const [row] = await write(ctx, async (tx) => {
    const v = { name: w.name, trigger: json(tx, w.trigger), steps: json(tx, w.steps) };
    if (id) return tx`update workflows set ${tx(v as never)} where id = ${id} and project_id = ${ctx.projectId} returning id`;
    const [{ n }] = await tx`select count(*)::int as n from workflows where project_id = ${ctx.projectId}`;
    if (n >= MAX_WORKFLOWS) throw new UserError(`You can keep ${MAX_WORKFLOWS} workflows and routines in a project. Delete one first.`);
    return tx`insert into workflows ${tx({ ...v, organisation_id: ctx.organisationId, project_id: ctx.projectId, kind: w.kind, created_by: ctx.userId } as never)} returning id`;
  });
  if (!row) throw new UserError("That workflow has gone.", 404);
  await audit(ctx, id ? `${w.kind}.changed` : `${w.kind}.created`, w.name);
  return row.id;
}
/** P63: a routine is the simple kind. The assistant does one job on a schedule and emails the finished report. */
export const saveRoutine = (ctx: Ctx, i: { name: string; ask: string; skill?: string; every: string; to: string[] }, id?: string): Promise<string> =>
  saveWorkflow(
    ctx,
    {
      name: i.name,
      kind: "routine",
      trigger: { type: "schedule", every: i.every },
      steps: [
        { kind: "look_up", ask: i.ask || (i.skill ? "Do the saved job." : ""), skill: i.skill || undefined },
        { kind: "email", to: i.to, subject: i.name },
      ],
    },
    id,
  );
export const workflows = (ctx: Ctx) =>
  read(
    ctx,
    (tx) => tx`select w.*, (select row_to_json(x) from (select id, status, created_at, finished_at, error from workflow_runs r where r.workflow_id = w.id order by created_at desc limit 1) x) as last
      from workflows w where w.project_id = ${ctx.projectId} order by w.created_at desc`,
  );
export async function workflow(ctx: Ctx, id: string): Promise<Row & { trigger: Trigger; steps: Step[] }> {
  const [w] = await read(ctx, (tx) => tx`select * from workflows where id::text = ${id} and project_id = ${ctx.projectId}`);
  if (!w) throw new UserError("That workflow was not found.", 404);
  return w as Row & { trigger: Trigger; steps: Step[] };
}
export async function switchWorkflow(ctx: Ctx, id: string, on: boolean): Promise<void> {
  const [w] = await write(ctx, (tx) => tx`update workflows set enabled = ${on} where id = ${id} and project_id = ${ctx.projectId} returning name, kind`);
  if (w) await audit(ctx, `${w.kind}.${on ? "switched_on" : "switched_off"}`, w.name);
}
export async function removeWorkflow(ctx: Ctx, id: string): Promise<void> {
  const [w] = await write(ctx, (tx) => tx`delete from workflows where id = ${id} and project_id = ${ctx.projectId} returning name, kind`);
  if (w) await audit(ctx, `${w.kind}.deleted`, w.name);
}

// ---------- running ----------
/** One row makes one run. Several rows make a batch, shown as a grid. */
export async function startWorkflow(ctx: Ctx, id: string, rows: Record<string, string>[] = [{}]): Promise<{ runs: string[]; batch: string | null }> {
  assertCanWrite(ctx);
  const w = await workflow(ctx, id);
  const columns = w.trigger.type === "manual" ? w.trigger.columns : [];
  const list = rows
    .map((r) =>
      Object.fromEntries(
        columns.map((c) => [
          c,
          String(r[c] ?? "")
            .trim()
            .slice(0, 1000),
        ]),
      ),
    )
    .filter((r) => !columns.length || Object.values(r).some(Boolean));
  if (!list.length) throw new UserError("Add at least one row.");
  if (list.length > MAX_ROWS) throw new UserError(`Run ${MAX_ROWS} rows or fewer at a time.`);
  const gap = list.findIndex((r) => Object.values(r).some((v) => !v));
  if (gap >= 0) throw new UserError(`Row ${gap + 1} has an empty box.`);
  const personal = findPersonalData(list.flatMap((r) => Object.values(r)).join(" \n "));
  if (personal) throw new UserError(`Please take out ${personal} from the rows.`);
  const batch = list.length > 1 ? randomUUID() : null;
  const made = await write(ctx, async (tx) => {
    const [{ n }] = await tx`select count(*)::int as n from workflow_runs where project_id = ${ctx.projectId} and status in ('queued','running')`;
    if (n + list.length > MAX_OPEN) throw new UserError("Too much is waiting to run. Try again when some of it has finished.");
    await tx`update workflows set last_run_at = now() where id = ${id}`;
    return tx`insert into workflow_runs ${tx(list.map((input) => ({ organisation_id: ctx.organisationId, project_id: ctx.projectId, workflow_id: id, batch_id: batch, input: json(tx, input), status: "queued" })) as never)} returning id`;
  });
  await audit(ctx, `${w.kind}.run`, w.name, { rows: list.length });
  for (const r of made) await enqueue("workflow_run", { id: r.id });
  return { runs: made.map((r) => r.id), batch };
}
/** Reads a grid pasted from a spreadsheet: one line for each run, in the order of the columns. */
export function readGrid(text: string, columns: string[]): Record<string, string>[] {
  const rows = text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => (l.includes("\t") ? l.split("\t") : columns.length > 1 ? l.split(/\s*[|,]\s*/) : [l]).map((c) => c.trim()));
  const head = rows[0]?.map((c) => c.toLowerCase());
  if (head && columns.every((c, i) => head[i] === c.toLowerCase())) rows.shift();
  return rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? ""])));
}
export async function runWorkflow(id: string): Promise<{ status: string }> {
  // Only one worker can take a run, so a repeated message does no harm.
  const [r] =
    await db()`update workflow_runs r set status = 'running', error = null from workflows w where r.id = ${id} and r.status = 'queued' and w.id = r.workflow_id returning r.*, w.steps as plan, w.name as workflow, w.kind as made_as`;
  if (!r) return { status: "skipped" };
  const ctx = await systemContext(r.project_id);
  const steps = r.plan as Step[];
  const outputs = r.outputs as Output[];
  try {
    assertCanWrite(ctx);
    for (let n = r.step as number; n < steps.length; n++) {
      const s = steps[n];
      if (s.kind === "approve") {
        await db()`update workflow_runs set status = 'waiting_approval', step = ${n} where id = ${id}`;
        await tellTeam(ctx, r, s.ask);
        return { status: "waiting_approval" };
      }
      const out = await runStep(ctx, s, { run: r, n, input: r.input, outputs });
      outputs.push({ kind: s.kind, at: new Date().toISOString(), ...out });
      await db()`update workflow_runs set step = ${n + 1}, outputs = ${json(db(), outputs)} where id = ${id}`;
    }
    await db()`update workflow_runs set status = 'done', finished_at = now() where id = ${id}`;
    return { status: "done" };
  } catch (e) {
    if (!(e instanceof UserError)) log("error", "workflow.failed", { run: id, reason: (e as Error).message });
    await db()`update workflow_runs set status = 'failed', error = ${messageOf(e)}, finished_at = now() where id = ${id}`;
    return { status: "failed" };
  }
}
type At = { run: Row; n: number; input: Record<string, string>; outputs: Output[] };
async function runStep(ctx: Ctx, s: Exclude<Step, { kind: "approve" }>, at: At): Promise<Omit<Output, "kind" | "at">> {
  const f = (t: string) => fill(t, at.input, at.outputs);
  const last = at.outputs.at(-1);
  switch (s.kind) {
    case "look_up": {
      const found = await withCredits(ctx, "agent_message", async () =>
        investigate(ctx, f(s.ask), { skill: s.skill ? await skillText(ctx, s.skill) : undefined, feature: "workflow", maxTokens: 3000 }),
      );
      return { title: "What we found", text: [found.text, found.note && `_${found.note}_`].filter(Boolean).join("\n\n") };
    }
    case "write": {
      const v = await voice(ctx);
      const r = await withCredits(ctx, "workflow_step", () =>
        complete(
          { ctx, feature: "workflow" },
          {
            tier: "small",
            system: systemPrompt("You do one step of a job a team has set up. Give only the finished text in Markdown, with no remarks about it. Use only facts in the material given.", v.system),
            messages: [
              {
                role: "user",
                content: `${v.input}\n\n${last ? untrusted("last result", clip(last.text, 16_000)) : ""}\n${
                  Object.keys(at.input).length
                    ? untrusted(
                        "details",
                        Object.entries(at.input)
                          .map(([k, x]) => `${k}: ${x}`)
                          .join("\n"),
                      )
                    : ""
                }\n\nYour job: ${fill(
                  s.ask,
                  at.input,
                  at.outputs.map((o) => ({ ...o, text: "the last result" })),
                )}`,
              },
            ],
            maxTokens: 3000,
          },
        ),
      );
      if (r.stop === "refusal" || !r.text.trim()) throw new LlmDeclined("empty");
      return { title: "Text", text: r.text.trim() };
    }
    case "content": {
      const id = await createContent(ctx, { kind: s.type, promptIds: s.promptIds, url: s.url ? f(s.url) : undefined, instructions: s.ask ? clip(f(s.ask), 2000) : undefined });
      const [c] = await db()`update content_items set status = 'review' where id = ${id} and status = 'draft' returning title, body`;
      return { title: c.title, text: c.body, link: `/p/${ctx.projectId}/content/${id}` };
    }
    case "audit_page": {
      const id = await auditPage(ctx, f(s.url));
      const [a] = await db()`select target, score from audits where id = ${id}`;
      const open =
        await db()`select message as title, severity from audit_issues where project_id = ${ctx.projectId} and url = ${a.target} and status = 'open' order by case severity when 'high' then 0 when 'medium' then 1 else 2 end limit 12`;
      return {
        title: `Page check: ${a.target}`,
        text: [`Score: ${a.score ?? "none"} out of 100.`, ...open.map((o) => `- ${o.title}`), open.length ? "" : "We found nothing to fix."].filter(Boolean).join("\n"),
        link: `/p/${ctx.projectId}/site/${id}`,
      };
    }
    case "email": {
      let sent = 0;
      for (const to of s.to) {
        const status = await sendEmail({
          to,
          subject: f(s.subject).replace(/\s+/g, " ").slice(0, 150),
          template: "workflow",
          organisationId: ctx.organisationId,
          dedupeKey: `workflow:${at.run.id}:${at.n}:${to}`,
          content: {
            heading: f(s.subject).slice(0, 150),
            intro: ctx.project.name,
            body: emailBody(last?.text ?? ""),
            button: { label: last?.link ? "Open it in Alugence" : "Open Alugence", url: appUrl(last?.link ?? `/p/${ctx.projectId}/actions/workflows/${at.run.workflow_id}`) },
            footer: `“${esc(at.run.workflow)}” sends this for ${esc(ctx.project.name)}. Anyone on the team can <a href="${esc(appUrl(`/p/${ctx.projectId}/actions/workflows/${at.run.workflow_id}`))}">change or stop it</a>.`,
          },
        });
        if (status === "sent" || status === "duplicate") sent++;
      }
      if (!sent) throw new UserError("The email could not be sent. The result is saved here.");
      return { title: `Emailed ${sent} of ${s.to.length}`, text: last?.text ?? "", link: last?.link };
    }
    case "notify": {
      const places = await db()`select * from webhook_endpoints where organisation_id = ${ctx.organisationId} and disabled_at is null`;
      if (!places.length) throw new UserError("Add a Slack or webhook address in workspace settings first.");
      let ok = 0;
      for (const p of places)
        if (
          (
            await deliver(p, {
              type: "workflow.result",
              title: `${ctx.project.name}: ${at.run.workflow}`,
              detail: clip(last?.text ?? "", 2500),
              link: appUrl(last?.link ?? `/p/${ctx.projectId}/actions/workflows/${at.run.workflow_id}`),
              data: { run_id: at.run.id, project_id: ctx.projectId },
            })
          ).ok
        )
          ok++;
      if (!ok) throw new UserError("None of your addresses answered.");
      return { title: `Sent to ${ok} of ${places.length}`, text: last?.text ?? "", link: last?.link };
    }
    case "task": {
      await addTask(ctx, { title: f(s.title).slice(0, 200), detail: clip([last?.text, last?.link && appUrl(last.link)].filter(Boolean).join("\n\n"), 4000), ownerId: s.ownerId ?? null });
      return { title: `Task added: ${f(s.title)}`, text: last?.text ?? "", link: `/p/${ctx.projectId}/actions?view=tasks` };
    }
  }
}
/** Links that start with a slash only work inside the app, so an email gets the full address. */
const emailBody = (text: string): string => toHtml(clip(text, 30_000).replace(/\]\(\/(?!\/)/g, `](${appUrl("/")}`));
async function tellTeam(ctx: Ctx, r: Row, ask?: string): Promise<void> {
  const people =
    await db()`select p.email from workflows w join profiles p on p.id = w.created_by join members m on m.user_id = p.id and m.organisation_id = w.organisation_id where w.id = ${r.workflow_id}`;
  // A grid of fifty rows sends one email, not fifty.
  for (const p of people)
    await sendEmail({
      to: p.email,
      subject: `Waiting for your approval: ${r.workflow}`,
      template: "approval",
      organisationId: ctx.organisationId,
      dedupeKey: `approval:${r.batch_id ?? `${r.id}:${r.step}`}:${p.email}`,
      content: {
        heading: "Something is waiting for you",
        body: `<p>${esc(r.workflow)} for ${esc(ctx.project.name)} has stopped until someone on the team says yes.${ask ? ` ${esc(ask)}` : ""}</p>`,
        button: { label: "Read and decide", url: appUrl(`/p/${ctx.projectId}/actions/reviews`) },
      },
    });
}
/** P64: the human step. A no ends the run. */
export async function decideRun(ctx: Ctx, id: string, yes: boolean, note = ""): Promise<void> {
  assertCanWrite(ctx);
  if (!ctx.userId || !["owner", "admin", "editor"].includes(ctx.role)) throw new UserError("Only a person on the team can approve this.", 403, "forbidden");
  const text = note.trim().slice(0, 500);
  const [r] = await write(
    ctx,
    (
      tx,
    ) => tx`update workflow_runs r set status = ${yes ? "queued" : "rejected"}, step = step + ${yes ? 1 : 0}, approved_by = ${ctx.userId}, approved_at = now(), note = ${text || null}, finished_at = ${yes ? null : tx`now()`},
        outputs = outputs || ${json(tx, [{ kind: "approve", title: yes ? "Approved" : "Not approved", text: "", at: new Date().toISOString() }])}
      from workflows w where r.id = ${id} and r.project_id = ${ctx.projectId} and r.status = 'waiting_approval' and w.id = r.workflow_id returning r.id, w.name, r.outputs`,
  );
  if (!r) throw new UserError("Someone has already decided this one.");
  // The step after an approval should see what was approved, not the word "Approved".
  const list = r.outputs as Output[];
  if (yes && list.length > 1) {
    const before = list[list.length - 2];
    list[list.length - 1] = { ...list[list.length - 1], text: before.text, ...(before.link ? { link: before.link } : {}) };
    await write(ctx, (tx) => tx`update workflow_runs set outputs = ${json(tx, list)} where id = ${id}`);
  }
  await audit(ctx, yes ? "workflow.approved" : "workflow.rejected", r.name, text ? { note: text } : {});
  if (yes) await enqueue("workflow_run", { id });
}
/** Starts a failed run again from the step that failed. Finished steps are not paid for twice. */
export async function retryRun(ctx: Ctx, id: string): Promise<void> {
  const [r] = await write(
    ctx,
    (tx) => tx`update workflow_runs set status = 'queued', error = null, finished_at = null where id = ${id} and project_id = ${ctx.projectId} and status = 'failed' returning id`,
  );
  if (!r) throw new UserError("Only a failed run can be tried again.");
  await enqueue("workflow_run", { id });
}
export const workflowRuns = (ctx: Ctx, o: { workflowId?: string; status?: string; batch?: string; limit?: number } = {}) =>
  read(
    ctx,
    (tx) => tx`select r.*, w.name as workflow, w.steps as plan, p.name as decided_by from workflow_runs r join workflows w on w.id = r.workflow_id left join profiles p on p.id = r.approved_by
      where r.project_id = ${ctx.projectId} ${o.workflowId ? tx`and r.workflow_id = ${o.workflowId}` : tx``} ${o.status ? tx`and r.status = ${o.status}` : tx``} ${o.batch ? tx`and r.batch_id::text = ${o.batch}` : tx``} order by r.created_at desc, r.id limit ${o.limit ?? 50}`,
  );

// ---------- starting by itself ----------
/** Runs hourly. Starts what is due, picks up anything left behind, and gives up on runs that stopped half way. */
export async function dueWorkflows(now = new Date()): Promise<{ started: number; resumed: number }> {
  const today = isoDay(now);
  const day = now.getUTCDay(),
    date = now.getUTCDate();
  let started = 0;
  if (now.getUTCHours() >= 6)
    for (const w of await db()`select w.id, w.project_id, w.organisation_id, w.trigger, w.name, w.kind from workflows w join projects p on p.id = w.project_id join organisations o on o.id = w.organisation_id
        where w.enabled and w.trigger ->> 'type' = 'schedule' and p.archived_at is null and not o.is_demo`) {
      const every = (w.trigger as { every: string }).every;
      if ((every === "week" && day !== 1) || (every === "month" && date !== 1)) continue;
      const ctx = await systemContext(w.project_id);
      if (ctx.access.level !== "full") continue;
      started += await begin(w, {}, `schedule:${w.id}:${today}`);
    }
  await db()`update workflow_runs set status = 'failed', error = 'It stopped half way. Press Try again.', finished_at = now() where status = 'running' and created_at < now() - interval '1 hour' and coalesce(approved_at, created_at) < now() - interval '1 hour'`;
  const left = await db()`select id from workflow_runs where status = 'queued' and created_at < now() - interval '10 minutes' order by created_at limit 200`;
  for (const r of left) await enqueue("workflow_run", { id: r.id });
  return { started, resumed: left.length };
}
async function begin(w: Row, input: Record<string, string>, key: string): Promise<number> {
  const [r] =
    await db()`insert into workflow_runs (organisation_id, project_id, workflow_id, input, status, dedupe_key) values (${w.organisation_id}, ${w.project_id}, ${w.id}, ${json(db(), input)}, 'queued', ${key}) on conflict (dedupe_key) do nothing returning id`;
  if (!r) return 0;
  await db()`update workflows set last_run_at = now() where id = ${w.id}`;
  await enqueue("workflow_run", { id: r.id });
  return 1;
}
/** Called when something happens in a project. The key stops the same event starting a workflow twice. */
export async function fireEvent(ctx: Ctx, event: string, key: string, input: { event: string; detail: string; link: string }): Promise<number> {
  if (ctx.access.level !== "full" || ctx.organisation.is_demo) return 0;
  let n = 0;
  for (const w of await db()`select id, project_id, organisation_id from workflows where project_id = ${ctx.projectId} and enabled and trigger ->> 'type' = 'event' and trigger ->> 'event' = ${event}`)
    n += await begin(w, input, `event:${w.id}:${key}`);
  return n;
}

// ---------- team activity ----------
const DOING: Record<string, string> = {
  "assistant.add_prompts": "added prompts through the assistant",
  "assistant.add_task": "added a task through the assistant",
  "workflow.approved": "approved",
  "workflow.rejected": "turned down",
  "content.approved": "approved",
  "edge.deployed": "put a page live for AI crawlers",
  "edge.rolled_back": "took a page down for AI crawlers",
};
/** "report.sent" reads as "report sent". */
export const actionWords = (a: string): string => DOING[a] ?? a.replace(/[._]/g, " ");
export const projectActivity = (ctx: Ctx, o: { userId?: string; limit?: number } = {}) =>
  read(
    ctx,
    (tx) => tx`select a.id, a.actor, a.action, a.target, a.detail, a.created_at, a.user_id, coalesce(p.name, p.email) as who from audit_log a left join profiles p on p.id = a.user_id
      where a.project_id = ${ctx.projectId} ${o.userId ? tx`and a.user_id::text = ${o.userId}` : tx``} order by a.id desc limit ${o.limit ?? 100}`,
  );
/** Everything in the project that is waiting for a person to say yes. */
export async function waiting(ctx: Ctx): Promise<{ runs: Row[]; content: Row[] }> {
  const [runs, content] = await Promise.all([
    workflowRuns(ctx, { status: "waiting_approval", limit: 100 }),
    read(ctx, (tx) => tx`select id, kind, title, score, brand_issues, updated_at from content_items where project_id = ${ctx.projectId} and status = 'review' order by updated_at limit 100`),
  ]);
  return { runs: [...runs], content: [...content] };
}
