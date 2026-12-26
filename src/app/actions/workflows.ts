"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/form";
import { act, lines, str } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { plural } from "@/lib/format";
import { requireProject } from "@/services/auth";
import { setContentStatus } from "@/services/content";
import { decideRun, readGrid, removeWorkflow, retryRun, saveRoutine, saveWorkflow, startWorkflow, switchWorkflow, workflow } from "@/services/workflows";

const ctxOf = async (projectId: string) => (await requireProject(projectId)).ctx;
const at = (projectId: string, id = "") => `/p/${projectId}/actions/workflows${id && `/${id}`}`;
const refresh = (projectId: string) => revalidatePath(`/p/${projectId}/actions`, "layout");

export async function keepWorkflow(projectId: string, id: string | null, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    let plan: { trigger?: unknown; steps?: unknown };
    try {
      plan = JSON.parse(str(f, "plan"));
    } catch {
      throw new UserError("Something in that workflow was not right. Reload the page and try again.");
    }
    const saved = await saveWorkflow(await ctxOf(projectId), { name: str(f, "name"), trigger: plan.trigger, steps: plan.steps }, id ?? undefined);
    refresh(projectId);
    redirect(at(projectId, saved));
  });
}
export async function keepRoutine(projectId: string, id: string | null, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const saved = await saveRoutine(
      await ctxOf(projectId),
      { name: str(f, "name"), ask: str(f, "ask"), skill: str(f, "skill") || undefined, every: str(f, "every"), to: lines(str(f, "to")) },
      id ?? undefined,
    );
    refresh(projectId);
    redirect(at(projectId, saved));
  });
}
export async function changeWorkflow(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  return act(
    async () => {
      const ctx = await ctxOf(projectId);
      const to = str(f, "do");
      if (to === "delete") {
        await removeWorkflow(ctx, id);
        refresh(projectId);
        redirect(at(projectId));
      }
      await switchWorkflow(ctx, id, to === "on");
      refresh(projectId);
    },
    str(f, "do") === "on" ? "Switched on." : "Switched off.",
  );
}
export async function runNow(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const w = await workflow(ctx, id);
    const columns = w.trigger.type === "manual" ? w.trigger.columns : [];
    const r = await startWorkflow(ctx, id, columns.length ? readGrid(str(f, "rows"), columns) : [{}]);
    refresh(projectId);
    if (r.batch) redirect(`${at(projectId, id)}?batch=${r.batch}`);
    return { ok: `${plural(r.runs.length, "run")} started. The result will appear below.` };
  });
}
export async function decideRunNow(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  const yes = str(f, "do") === "yes";
  return act(
    async () => {
      await decideRun(await ctxOf(projectId), id, yes, str(f, "note"));
      refresh(projectId);
    },
    yes ? "Approved. The next step is running." : "Stopped. Nothing else will happen.",
  );
}
export async function tryAgain(projectId: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    await retryRun(await ctxOf(projectId), id);
    refresh(projectId);
  }, "Trying again.");
}
export async function reviewContent(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  const yes = str(f, "do") === "yes";
  return act(
    async () => {
      await setContentStatus(await ctxOf(projectId), id, yes ? "approved" : "draft");
      refresh(projectId);
    },
    yes ? "Approved." : "Sent back to draft.",
  );
}
