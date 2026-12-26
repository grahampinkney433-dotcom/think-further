"use server";
import { revalidatePath } from "next/cache";
import type { FormState } from "@/components/form";
import { act, str, strs } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { plural } from "@/lib/format";
import { requireProject } from "@/services/auth";
import { joinBenchmarks } from "@/services/benchmarks";
import { watchAgents } from "@/services/collect";
import { deployEdge, newEdgeKey, previewEdge, rollbackEdge, switchEdge } from "@/services/edge";
import { checkPlacements, shoppingAudit } from "@/services/products";
import { addPrompts } from "@/services/prompts";
import { alreadyTracked, lookupDemand, mentionsNow, researchTopic, tally } from "@/services/research";
import { askAs, savePersona } from "@/services/segments";

const ctxOf = async (projectId: string) => (await requireProject(projectId)).ctx;
const refresh = (projectId: string) => revalidatePath(`/p/${projectId}`, "layout");

export async function lookUp(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const found = await researchTopic(ctx, { find: str(f, "find"), engine: str(f, "engine"), country: str(f, "country") });
    return {
      data: {
        ...found,
        ...tally(found),
        tracked: await alreadyTracked(
          ctx,
          found.questions.map((q) => q.question),
        ),
      },
    };
  });
}
export async function trackFound(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const texts = strs(f, "ask");
    if (!texts.length) throw new UserError("Tick at least one question.");
    const r = await addPrompts(await ctxOf(projectId), texts.map((text) => ({ text, origin: "research" })) as never);
    refresh(projectId);
    return {
      ok: `${plural(r.added.length, "prompt")} added.${r.duplicates ? ` ${plural(r.duplicates, "duplicate")} skipped.` : ""}${r.refused.length ? ` ${r.refused.length} refused: ${r.refused[0].why}` : ""}`,
    };
  });
}
export async function findDemand(projectId: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const r = await lookupDemand(await ctxOf(projectId));
    refresh(projectId);
    return { ok: r.checked ? `We looked up ${plural(r.checked, "prompt")} and found an estimate for ${r.found}.` : "Every prompt already has a figure." };
  });
}
export async function keepPersona(projectId: string, id: string | null, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await savePersona(await ctxOf(projectId), { name: str(f, "name"), description: str(f, "description"), voice: str(f, "voice") }, id ?? undefined);
    refresh(projectId);
  }, "Persona saved.");
}
export async function askAsPersona(projectId: string, personaId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const r = await askAs(await ctxOf(projectId), personaId, strs(f, "ids"));
    refresh(projectId);
    return { ok: `${plural(r.added, "prompt")} added for this persona.${r.duplicates ? ` ${r.duplicates} already there.` : ""}` };
  });
}
export async function lookForMentions(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const n = await mentionsNow(await ctxOf(projectId), str(f, "brand"));
    refresh(projectId);
    return { ok: n ? `${plural(n, "new page")} found.` : "Nothing new found." };
  });
}
export async function checkPlaces(projectId: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const n = await checkPlacements(await ctxOf(projectId));
    refresh(projectId);
    return { ok: n ? `We checked ${plural(n, "website")}.` : "These were all checked in the last 30 days." };
  });
}
export async function setBenchmark(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  const join = str(f, "do") !== "leave";
  return act(
    async () => {
      const sector = str(f, "sector");
      if (join && !sector) throw new UserError("Choose your industry.");
      await joinBenchmarks(await ctxOf(projectId), join ? sector : null);
      refresh(projectId);
    },
    join ? "You have joined. The comparison is worked out every Monday." : "You have left. Your answers will not be used from the next update.",
  );
}
export async function checkShop(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await shoppingAudit(await ctxOf(projectId), str(f, "url"));
    refresh(projectId);
  }, "Checked.");
}

// ---------- pages for AI crawlers ----------
export async function makeEdge(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await previewEdge(await ctxOf(projectId), str(f, "url"));
    refresh(projectId);
  }, "Preview made. Read it below before you put it live.");
}
export async function changeEdge(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  const live = str(f, "do") === "live";
  return act(
    async () => {
      const ctx = await ctxOf(projectId);
      if (live) await deployEdge(ctx, id);
      else await rollbackEdge(ctx, id);
      refresh(projectId);
    },
    live ? "Live. AI crawlers get this version within five minutes." : "Taken down. Everyone gets your normal page within five minutes.",
  );
}
export async function edgeKey(projectId: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const secret = await newEdgeKey(await ctxOf(projectId));
    refresh(projectId);
    return { secret };
  });
}
export async function edgeSwitch(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await switchEdge(await ctxOf(projectId), str(f, "do") === "on");
    refresh(projectId);
  });
}
export async function setAgentWatch(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await watchAgents(await ctxOf(projectId), str(f, "do") === "on");
    refresh(projectId);
  });
}
