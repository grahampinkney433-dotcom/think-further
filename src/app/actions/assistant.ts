"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/form";
import { act, str } from "@/lib/action";
import { ask, decide, dropMemory, dropThread, saveMemory } from "@/services/assistant";
import { requireProject } from "@/services/auth";

const ctxOf = async (projectId: string) => (await requireProject(projectId)).ctx;
const home = (projectId: string) => `/p/${projectId}/assistant`;

export async function askAssistant(projectId: string, threadId: string | null, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const id = await ask(await ctxOf(projectId), { threadId: threadId ?? undefined, text: str(f, "text"), skill: str(f, "skill") || undefined });
    revalidatePath(home(projectId));
    redirect(`${home(projectId)}?chat=${id}#latest`);
  });
}
export async function decideProposal(projectId: string, messageId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ok = await decide(await ctxOf(projectId), messageId, str(f, "do") === "yes");
    revalidatePath(`/p/${projectId}`, "layout");
    return { ok };
  });
}
export async function deleteChat(projectId: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    await dropThread(await ctxOf(projectId), id);
    revalidatePath(home(projectId));
    redirect(home(projectId));
  });
}
export async function keepMemory(projectId: string, kind: "memory" | "skill", _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await saveMemory(await ctxOf(projectId), kind, str(f, "name"), str(f, "content"));
    revalidatePath(home(projectId));
  });
}
export async function deleteMemory(projectId: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    await dropMemory(await ctxOf(projectId), id);
    revalidatePath(home(projectId));
  }, "Removed.");
}
