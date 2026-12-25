"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/form";
import { enqueue } from "@/jobs/queue";
import { act, lines, num, str, strs } from "@/lib/action";
import { CORE_ENGINES, LIVE_ENGINES } from "@/lib/config";
import { UserError } from "@/lib/errors";
import { plural } from "@/lib/format";
import { DEFAULT_WEIGHTS, type Weights } from "@/lib/metrics";
import { requireProject } from "@/services/auth";
import { type BrandInput, decideBrand, removeBrand, saveBrand } from "@/services/brands";
import { write } from "@/services/context";
import { type Discovery, discover, finishSetup } from "@/services/discovery";
import { updateProject } from "@/services/organisations";
import { addPrompts, dismissSuggestions, editPrompts, type PromptPatch, readImport, type SuggestSource, suggestPrompts } from "@/services/prompts";
import { checkNow } from "@/services/tracking";

const ctxOf = async (projectId: string) => (await requireProject(projectId)).ctx;
const summary = (r: { added: string[]; duplicates: number; refused: { text: string; why: string }[] }, word = "added"): string =>
  [
    `${plural(r.added.length, "prompt")} ${word}.`,
    r.duplicates ? `${plural(r.duplicates, "duplicate")} skipped.` : "",
    r.refused.length ? `${r.refused.length} refused: ${[...new Set(r.refused.map((x) => x.why))].slice(0, 3).join(" ")}` : "",
  ]
    .filter(Boolean)
    .join(" ");

export async function lookAtSite(projectId: string): Promise<Discovery> {
  return discover(await ctxOf(projectId));
}
export async function completeSetup(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const names = f.getAll("competitor").map(String),
      sites = f.getAll("competitor_site").map(String);
    const texts = f.getAll("prompt").map(String),
      topics = f.getAll("topic").map(String);
    await finishSetup(await ctxOf(projectId), {
      brand: str(f, "brand"),
      aliases: lines(str(f, "aliases")),
      industry: str(f, "industry"),
      competitors: names.map((name, i) => ({ name, domain: sites[i] ?? "" })),
      prompts: texts,
      topics: Object.fromEntries(texts.map((t, i) => [t.trim(), topics[i] ?? ""])),
    });
    redirect(`/p/${projectId}?welcome=1`);
  });
}

export async function addPrompt(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const shared = {
      country: str(f, "country") || undefined,
      city: str(f, "city") || null,
      language: str(f, "language") || undefined,
      topic: str(f, "topic") || null,
      tags: lines(str(f, "tags")),
      frequency: str(f, "frequency") === "weekly" ? ("weekly" as const) : ("daily" as const),
      engines: strs(f, "engines"),
      personaId: str(f, "persona") || null,
    };
    const file = f.get("file");
    const text = file instanceof File && file.size ? (file.size > 2_000_000 ? "" : await file.text()) : str(f, "text");
    if (!text) throw new UserError("Type or paste at least one prompt, or choose a CSV file under 2 MB.");
    const rows = readImport(text).map((p) => ({
      ...p,
      country: p.country ?? shared.country,
      city: p.city ?? shared.city,
      language: p.language ?? shared.language,
      topic: p.topic ?? shared.topic,
      tags: [...(p.tags ?? []), ...shared.tags],
      frequency: p.frequency === "weekly" ? p.frequency : shared.frequency,
      engines: p.engines?.length ? p.engines : shared.engines,
      personaId: shared.personaId,
    }));
    const r = await addPrompts(ctx, rows);
    if (r.added.length) await enqueue("schedule", { projectId });
    revalidatePath(`/p/${projectId}/prompts`);
    if (!r.added.length) throw new UserError(summary(r));
    return { ok: summary(r) };
  });
}
export async function bulkPrompts(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const ids = strs(f, "ids"),
      what = str(f, "do"),
      value = str(f, "value");
    if (!ids.length) throw new UserError("Tick at least one prompt first.");
    if (what === "recheck") {
      await enqueue("check", {
        ids: await checkNow(
          ctx,
          ids,
          CORE_ENGINES.map((e) => e.id).filter((e) => ctx.project.engines.includes(e)),
        ),
        projectId,
      });
      return { ok: `Checking ${plural(ids.length, "prompt")} now. Results appear on each prompt in a minute or two.` };
    }
    const patches: Record<string, PromptPatch> = {
      pause: { status: "paused" },
      resume: { status: "active" },
      archive: { status: "archived" },
      topic: { topic: value || null },
      category: { category: value || null },
      tag: { addTags: lines(value) },
      untag: { removeTags: lines(value) },
      intent: { intent: value },
      funnel: { funnel: value },
      daily: { frequency: "daily" },
      weekly: { frequency: "weekly" },
      value: { commercialValue: value === "" ? null : Number(value) / 100 },
      branded: { branded: true },
      unbranded: { branded: false },
    };
    if (!patches[what]) throw new UserError("Choose what to do with the ticked prompts.");
    if (["tag", "untag"].includes(what) && !value) throw new UserError("Type a tag.");
    const n = await editPrompts(ctx, ids, patches[what]);
    if (what === "resume") await enqueue("schedule", { projectId });
    revalidatePath(`/p/${projectId}/prompts`);
    return { ok: `${plural(n, "prompt")} changed.` };
  });
}
export async function savePrompt(projectId: string, promptId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const value = num(f, "value");
    await editPrompts(await ctxOf(projectId), [promptId], {
      topic: str(f, "topic") || null,
      category: str(f, "category") || null,
      intent: str(f, "intent"),
      funnel: str(f, "funnel"),
      frequency: str(f, "frequency"),
      engines: strs(f, "engines"),
      personaId: str(f, "persona") || null,
      branded: str(f, "branded") === "1",
      commercialValue: value === null ? null : value / 100,
    });
    revalidatePath(`/p/${projectId}/prompts/${promptId}`);
  });
}
export async function recheck(projectId: string, promptId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const engines = strs(f, "engines");
    await enqueue("check", { ids: await checkNow(ctx, [promptId], engines), projectId });
    redirect(`/p/${projectId}/prompts/${promptId}?checking=1`);
  });
}
export async function findPrompts(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const n = await suggestPrompts(await ctxOf(projectId), str(f, "source") as SuggestSource, str(f, "input"));
    revalidatePath(`/p/${projectId}/prompts/ideas`);
    return { ok: n ? `${plural(n, "new idea")} below.` : "No new ideas this time. Try a different source." };
  });
}
export async function decideIdeas(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const ids = strs(f, "ids");
    if (!ids.length) throw new UserError("Tick at least one idea first.");
    if (str(f, "do") === "dismiss") await dismissSuggestions(ctx, ids);
    else {
      await editPrompts(ctx, ids, { status: "active" });
      await enqueue("schedule", { projectId });
    }
    revalidatePath(`/p/${projectId}/prompts/ideas`);
    return { ok: str(f, "do") === "dismiss" ? "Removed." : `${plural(ids.length, "prompt")} now tracked.` };
  });
}

export async function saveBrandForm(projectId: string, brandId: string | null, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    if (str(f, "do") === "remove" && brandId) await removeBrand(ctx, brandId);
    else
      await saveBrand(
        ctx,
        {
          kind: (str(f, "kind") || "competitor") as BrandInput["kind"],
          name: str(f, "name"),
          aliases: lines(str(f, "aliases")),
          domains: lines(str(f, "domains")),
          contextWords: lines(str(f, "context")),
          excludePhrases: lines(str(f, "exclude")),
        },
        brandId ?? undefined,
      );
    revalidatePath(`/p/${projectId}`, "layout");
    return { ok: "Saved. We are reading your stored answers again with this change." };
  });
}
export async function decideCompetitor(projectId: string, brandId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await decideBrand(await ctxOf(projectId), brandId, str(f, "do") === "accept");
    revalidatePath(`/p/${projectId}`, "layout");
  });
}
export async function saveProject(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const engines = strs(f, "engines").filter((e) => LIVE_ENGINES.some((x) => x.id === e));
    if (!engines.length) throw new UserError("Keep at least one engine.");
    if (!str(f, "name")) throw new UserError("Enter a project name.");
    await updateProject(ctx, {
      name: str(f, "name"),
      industry: str(f, "industry") || null,
      engines,
      benchmark_opt_in: str(f, "benchmark") === "1",
      timezone: str(f, "timezone") || ctx.project.timezone,
    });
    revalidatePath(`/p/${projectId}`, "layout");
  });
}
export async function saveWeights(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    if (str(f, "do") === "reset") {
      await write(ctx, (tx) => tx`update projects set score_weights = null where id = ${projectId}`);
      revalidatePath(`/p/${projectId}`, "layout");
      return { ok: "Back to the standard weights." };
    }
    const w = Object.fromEntries((Object.keys(DEFAULT_WEIGHTS) as (keyof Weights)[]).map((k) => [k, Math.min(100, Math.max(0, num(f, k) ?? 0))])) as Weights;
    if (!Object.values(w).some((v) => v > 0)) throw new UserError("At least one weight must be above zero.");
    await updateProject(ctx, { score_weights: w });
    revalidatePath(`/p/${projectId}`, "layout");
    return { ok: "Saved. Every score now uses these weights, including past dates." };
  });
}
export async function addNote(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const text = str(f, "text").slice(0, 120),
      day = str(f, "day");
    if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new UserError("Add a date and a short note.");
    await write(ctx, (tx) => tx`insert into annotations (organisation_id, project_id, day, text) values (${ctx.organisationId}, ${projectId}, ${day}, ${text})`);
    revalidatePath(`/p/${projectId}/visibility`);
    return { ok: "Note added to the chart." };
  });
}
export async function removeNote(projectId: string, id: string, _: FormState, _f: FormData): Promise<FormState> {
  return act(async () => {
    await write(await ctxOf(projectId), (tx) => tx`delete from annotations where id = ${id} and project_id = ${projectId} and kind = 'note'`);
    revalidatePath(`/p/${projectId}/visibility`);
  });
}
