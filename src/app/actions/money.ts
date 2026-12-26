"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/form";
import { enqueue } from "@/jobs/queue";
import { act, num, str, strs } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { comingSoon } from "@/lib/features";
import { plural } from "@/lib/format";
import { connector } from "@/providers/integrations";
import { requireProject } from "@/services/auth";
import { assertCanWrite, write } from "@/services/context";
import { chooseAccount, connectWithKeys, disconnect, type ImportKind, importFile, integration } from "@/services/integrations";
import { trackTerms } from "@/services/paid";
import { rateLimit } from "@/services/ratelimit";
import { type Settings, saveSettings } from "@/services/revenue";
import { addSegment, clearQuestions, importQuestions, makePersona, promptsFromQuestions, type QuestionSource, removeSegment, type SegmentField } from "@/services/segments";

const ctxOf = async (projectId: string) => (await requireProject(projectId)).ctx;
const refresh = (projectId: string) => revalidatePath(`/p/${projectId}`, "layout");

export async function connectKeys(projectId: string, provider: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    if (comingSoon(provider)) throw new UserError("That connection is coming soon.");
    const ctx = await ctxOf(projectId);
    if (provider === "shopify" && !str(f, "client_id")) redirect(`/api/connect/shopify/start?${new URLSearchParams({ project: projectId, shop: str(f, "shop") })}`);
    await connectWithKeys(ctx, provider, Object.fromEntries([...f.entries()].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, String(v).trim()])));
    refresh(projectId);
    return { ok: connector(provider)?.sync ? "Connected. The first import has started." : "Connected." };
  });
}
export async function pickAccount(projectId: string, provider: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const extra = Object.fromEntries(["ref_property", "heard_property"].filter((k) => f.has(k)).map((k) => [k, str(f, k)]));
    await chooseAccount(await ctxOf(projectId), provider, str(f, "account"), extra);
    refresh(projectId);
    return { ok: connector(provider)?.sync ? "Saved. An import has started." : "Saved." };
  });
}
export async function syncNow(projectId: string, provider: string): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    assertCanWrite(ctx);
    const row = await integration(ctx, provider);
    if (!row) throw new UserError("Connect this first.");
    await rateLimit("sync", row.id, 4, 3600);
    await enqueue("sync", { integrationId: row.id });
  }, "Importing now. This can take a few minutes.");
}
export async function removeConnection(projectId: string, provider: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await disconnect(await ctxOf(projectId), provider, f.get("delete_data") === "1");
    refresh(projectId);
  }, "Disconnected. We have deleted the saved key.");
}
export async function uploadData(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const file = f.get("file");
    if (!(file instanceof File) || !file.size) throw new UserError("Choose a CSV file.");
    const r = await importFile(await ctxOf(projectId), str(f, "kind") as ImportKind, await file.text());
    refresh(projectId);
    const why = [...new Set(r.skipped.map((s) => `row ${s.row}: ${s.why}`))].slice(0, 3).join("; ");
    return { ok: `${plural(r.saved, "row")} saved.${r.skipped.length ? ` ${r.skipped.length} skipped (${why}).` : ""}` };
  });
}
export async function saveAttribution(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const pair = (k: string, scale = 1) => {
      const [low, high] = [num(f, `${k}_low`), num(f, `${k}_high`)];
      if ((low === null) !== (high === null)) throw new UserError("Fill in both the low and the high figure, or neither.");
      return low === null || high === null ? null : { low: low / scale, high: high / scale };
    };
    await saveSettings(await ctxOf(projectId), {
      currency: str(f, "currency").toUpperCase(),
      window_days: num(f, "window_days") ?? 30,
      model: str(f, "model") as Settings["model"],
      include_refunds: f.get("include_refunds") === "1",
      click_rate: pair("click_rate", 100),
      conversion_rate: pair("conversion_rate", 100),
      order_value: pair("order_value"),
    });
    refresh(projectId);
  });
}
export async function trackSearchTerms(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const picked = strs(f, "term");
    if (!picked.length) throw new UserError("Tick at least one search term.");
    const r = await trackTerms(await ctxOf(projectId), picked);
    refresh(projectId);
    return { ok: `${plural(r.added.length, "prompt")} added.${r.duplicates ? ` ${r.duplicates} already tracked.` : ""}` };
  });
}
export async function saveSegment(projectId: string, field: SegmentField, value: string): Promise<FormState> {
  return act(async () => {
    await addSegment(await ctxOf(projectId), field, value);
    refresh(projectId);
  }, "Segment saved.");
}
export async function deleteSegment(projectId: string, id: string): Promise<FormState> {
  return act(async () => {
    await removeSegment(await ctxOf(projectId), id);
    refresh(projectId);
  }, "Removed.");
}
export async function createPersona(projectId: string, segmentId: string): Promise<FormState> {
  return act(async () => {
    const r = await makePersona(await ctxOf(projectId), segmentId);
    refresh(projectId);
    return { ok: `Persona made, with ${plural(r.questions, "suggested prompt")} waiting in Prompts.` };
  });
}
export async function deletePersona(projectId: string, id: string): Promise<FormState> {
  return act(async () => {
    await write(await ctxOf(projectId), (tx) => tx`delete from personas where project_id = ${projectId} and id = ${id}`);
    refresh(projectId);
  }, "Removed.");
}
export async function uploadQuestions(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const file = f.get("file");
    const text = file instanceof File && file.size ? await file.text() : str(f, "text");
    if (!text) throw new UserError("Choose a file or paste some text.");
    const r = await importQuestions(await ctxOf(projectId), str(f, "source") as QuestionSource, text);
    refresh(projectId);
    return { ok: `${plural(r.saved, "question")} found and saved. Everything else in the text was thrown away.` };
  });
}
export async function deleteQuestions(projectId: string, source: QuestionSource): Promise<FormState> {
  return act(async () => {
    await clearQuestions(await ctxOf(projectId), source);
    refresh(projectId);
  }, "Deleted.");
}
export async function questionsToPrompts(projectId: string): Promise<FormState> {
  return act(async () => {
    const n = await promptsFromQuestions(await ctxOf(projectId));
    refresh(projectId);
    return { ok: `${plural(n, "suggested prompt")} waiting in Prompts.` };
  });
}
