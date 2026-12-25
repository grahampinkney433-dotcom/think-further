"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/form";
import { enqueue } from "@/jobs/queue";
import { act, lines, num, str, strs } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { makeLlmsTxt, makeSchema, schemaTag } from "@/lib/generators";
import { safeFetch } from "@/lib/net";
import { readPage } from "@/lib/page";
import { pageKind } from "@/lib/page-checks";
import { draftCorrection, moveCorrection, removeAttribute, saveAttribute, traceSource } from "@/services/accuracy";
import { requireProject } from "@/services/auth";
import { addLogSource, removeLogSource, uploadLogs } from "@/services/bots";
import { facts, removeFact, saveFact, saveVoice } from "@/services/brandkit";
import { type Kind as ContentKind, createContent, draftFromBrief, removeContent, restoreVersion, rewriteSection, saveContent, setContentStatus } from "@/services/content";
import { assertCanWrite } from "@/services/context";
import { recordChange, removeChange } from "@/services/lift";
import { lastDays } from "@/services/measure";
import { draftPitch, fillOutreach, moveOutreach, removeOutreach } from "@/services/outreach";
import { publishDraft } from "@/services/publish";
import { rateLimit } from "@/services/ratelimit";
import { refreshRecommendations, setRecommendation } from "@/services/recommend";
import { accessCheck, auditPage, latestAudit, setIssue, startCrawl, verifyFix } from "@/services/site";
import { addTask, editTask, moveTask, removeTask, sendToTrello } from "@/services/tasks";

const ctxOf = async (projectId: string) => (await requireProject(projectId)).ctx;
const refresh = (projectId: string) => revalidatePath(`/p/${projectId}`, "layout");

// ---------- to do ----------
export async function decide(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  return act(
    async () => {
      const ctx = await ctxOf(projectId);
      if (str(f, "do") === "task") await addTask(ctx, { title: str(f, "title"), detail: str(f, "detail"), ownerId: ctx.userId, recommendationId: id });
      else await setRecommendation(ctx, id, str(f, "do") === "open" ? "open" : "dismissed");
      refresh(projectId);
    },
    str(f, "do") === "task" ? "Added to your tasks." : "Done.",
  );
}
export async function refreshActions(projectId: string): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    assertCanWrite(ctx);
    await rateLimit("recommend", projectId, 6, 3600);
    await refreshRecommendations(ctx);
    refresh(projectId);
  }, "The list is up to date.");
}
export async function newTask(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await addTask(await ctxOf(projectId), {
      title: str(f, "title"),
      detail: str(f, "detail"),
      ownerId: str(f, "owner") || null,
      dueOn: str(f, "due") || null,
      issueId: str(f, "issue") || null,
      correctionId: str(f, "correction") || null,
    });
    refresh(projectId);
  }, "Task added.");
}
export async function saveTask(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await editTask(await ctxOf(projectId), id, { title: str(f, "title"), detail: str(f, "detail"), ownerId: str(f, "owner") || null, dueOn: str(f, "due") || null });
    refresh(projectId);
  });
}
export async function setTask(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const to = str(f, "status");
    if (to === "delete") await removeTask(ctx, id);
    else {
      const { note } = await moveTask(ctx, id, to, str(f, "proof"));
      refresh(projectId);
      return { ok: note ?? "Saved." };
    }
    refresh(projectId);
  });
}
export async function toTrello(projectId: string): Promise<FormState> {
  return act(async () => {
    const n = await sendToTrello(await ctxOf(projectId), []);
    refresh(projectId);
    return { ok: `Added ${n} ${n === 1 ? "card" : "cards"} to Trello.` };
  });
}

// ---------- wrong claims ----------
export async function correction(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const what = str(f, "do");
    if (what === "draft") await draftCorrection(ctx, id);
    else if (what === "trace") {
      assertCanWrite(ctx);
      await rateLimit("trace", projectId, 20, 3600);
      const r = await traceSource(ctx, id);
      refresh(projectId);
      return { ok: r.confirmed ? "We found the wrong detail on a page AI links to." : "We could not find the wrong detail on the pages AI links to." };
    } else await moveCorrection(ctx, id, what, f.has("draft") ? str(f, "draft") : undefined);
    refresh(projectId);
  });
}

// ---------- outreach ----------
export async function findOutreach(projectId: string): Promise<FormState> {
  return act(async () => {
    const n = await fillOutreach(await ctxOf(projectId), lastDays(28));
    refresh(projectId);
    return { ok: n ? `Added ${n} ${n === 1 ? "website" : "websites"}.` : "There are no new websites to add." };
  });
}
export async function saveOutreach(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const what = str(f, "do");
    if (what === "pitch") await draftPitch(ctx, id, str(f, "note"));
    else if (what === "delete") await removeOutreach(ctx, id);
    else await moveOutreach(ctx, id, { status: str(f, "status"), contact: str(f, "contact"), ...(f.has("pitch") ? { pitch: str(f, "pitch") } : {}) });
    refresh(projectId);
  });
}

// ---------- did it work? ----------
export async function newChange(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await recordChange(await ctxOf(projectId), { title: str(f, "title"), madeOn: str(f, "made_on"), url: str(f, "url") || undefined, promptIds: strs(f, "prompt"), days: num(f, "days") ?? 14 });
    refresh(projectId);
  }, "Saved. We will test it every day until the end date.");
}
export async function deleteChange(projectId: string, id: string): Promise<FormState> {
  return act(async () => {
    await removeChange(await ctxOf(projectId), id);
    refresh(projectId);
  }, "Deleted.");
}

// ---------- website ----------
export async function crawlNow(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await startCrawl(await ctxOf(projectId), num(f, "pages") ?? undefined);
    refresh(projectId);
  }, "The check has started. It takes a few minutes.");
}
export async function checkPageNow(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const id = await auditPage(await ctxOf(projectId), str(f, "url"));
    redirect(`/p/${projectId}/site/${id}`);
  });
}
export async function checkAccess(projectId: string): Promise<FormState> {
  return act(async () => {
    await rateLimit("access", projectId, 10, 3600);
    await accessCheck(await ctxOf(projectId));
    refresh(projectId);
  }, "Checked just now.");
}
export async function issue(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(
    async () => {
      const ctx = await ctxOf(projectId);
      const what = str(f, "do");
      const ids = strs(f, "id");
      if (what === "check") {
        const r = await verifyFix(ctx, ids[0]);
        refresh(projectId);
        return r.fixed ? { ok: `Fixed. ${r.found}` } : { error: `Not fixed yet. ${r.found}` };
      }
      if (what === "task") await addTask(ctx, { title: str(f, "title"), detail: str(f, "detail"), issueId: ids[0], ownerId: ctx.userId });
      else await setIssue(ctx, ids, what === "open" ? "open" : "ignored");
      refresh(projectId);
    },
    str(f, "do") === "task" ? "Added to your tasks." : "Done.",
  );
}
export async function addLogs(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const secret = await addLogSource(await ctxOf(projectId), str(f, "kind"));
    refresh(projectId);
    return { ok: "Your log key is ready.", secret };
  });
}
export async function removeLogs(projectId: string, id: string): Promise<FormState> {
  return act(async () => {
    await removeLogSource(await ctxOf(projectId), id);
    refresh(projectId);
  }, "Removed. That key no longer works.");
}
export async function uploadLogFile(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const file = f.get("file");
    if (!(file instanceof File) || !file.size) throw new UserError("Choose a file.");
    if (file.size > 9_500_000) throw new UserError("That file is over 9.5 MB. Split it, or connect your logs instead.");
    const ctx = await ctxOf(projectId);
    const raw = Buffer.from(await file.arrayBuffer());
    const zipped = raw[0] === 0x1f && raw[1] === 0x8b;
    const text = zipped ? (await import("node:zlib")).gunzipSync(raw, { maxOutputLength: 120_000_000 }).toString("utf8") : raw.toString("utf8");
    const r = await uploadLogs(ctx, text);
    refresh(projectId);
    return { ok: `Read ${r.lines.toLocaleString("en-GB")} lines and found ${r.bots.toLocaleString("en-GB")} AI crawler visits and ${r.visits.toLocaleString("en-GB")} visits sent by AI assistants.` };
  });
}
export async function makeCode(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    await rateLimit("generate", projectId, 60, 3600);
    if (str(f, "what") === "llms") {
      const a = await latestAudit(ctx, "site");
      if (!a) throw new UserError("Check your site first, so we know which pages you have.");
      const { auditWithPages } = await import("@/services/site");
      const pages = ((await auditWithPages(ctx, a.id))?.pages ?? [])
        .filter((p) => p.status_code === 200 && p.score >= 40)
        .map((p) => ({ url: p.url as string, title: p.title as string, kind: p.kind as string, description: p.description as string }));
      const home = pages.find((p) => p.kind === "home");
      return {
        ok: "Ready. Save it as llms.txt at the top level of your site.",
        data: { code: makeLlmsTxt({ brand: ctx.project.name, summary: str(f, "summary") || home?.description || `The website of ${ctx.project.name}.`, facts: (await facts(ctx)) as never, pages }) },
      };
    }
    const r = await safeFetch(/^https?:/.test(str(f, "url")) ? str(f, "url") : `https://${str(f, "url")}`);
    if (r.status !== 200) throw new UserError(`That page answered with code ${r.status}.`);
    const page = readPage(r.body, r.url);
    const { json, missing } = makeSchema(page, { url: r.url, kind: pageKind(r.url, page), brand: ctx.project.name, domain: ctx.project.domain });
    return { ok: "Ready. Paste it inside the head of that page.", data: { code: schemaTag(json), missing } };
  });
}

// ---------- brand facts and voice ----------
export async function fact(projectId: string, id: string | null, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    if (str(f, "do") === "delete" && id) await removeFact(ctx, id);
    else await saveFact(ctx, { category: str(f, "category"), subject: str(f, "subject"), value: str(f, "value"), sourceUrl: str(f, "source") }, id ?? undefined);
    await enqueue("recommend", { projectId });
    refresh(projectId);
  }, "Saved. We are checking what AI says against your facts.");
}
export async function voice(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await saveVoice(await ctxOf(projectId), {
      tone: str(f, "tone"),
      approvedClaims: str(f, "approved")
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean),
      bannedPhrases: lines(str(f, "banned")),
    });
    refresh(projectId);
  });
}
export async function attribute(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    if (str(f, "delete")) await removeAttribute(ctx, str(f, "delete"));
    else await saveAttribute(ctx, str(f, "label"), lines(str(f, "synonyms")));
    refresh(projectId);
  });
}

// ---------- content ----------
export async function write(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const id = await createContent(await ctxOf(projectId), {
      kind: str(f, "kind") as ContentKind,
      promptIds: strs(f, "prompt"),
      url: str(f, "url") || undefined,
      instructions: str(f, "instructions") || undefined,
      rivalIds: strs(f, "rival"),
    });
    redirect(`/p/${projectId}/content/${id}`);
  });
}
export async function saveDraft(projectId: string, id: string, title: string, body: string): Promise<{ score?: number; error?: string }> {
  const r = await act(async () => ({ ok: "Saved.", data: await saveContent(await ctxOf(projectId), id, { title, body }) }));
  refresh(projectId);
  return r?.error ? { error: r.error } : { score: r?.data?.score };
}
export async function contentStep(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    const what = str(f, "do");
    if (what === "delete") {
      await removeContent(ctx, id);
      redirect(`/p/${projectId}/content`);
    }
    if (what === "article") redirect(`/p/${projectId}/content/${await draftFromBrief(ctx, id)}`);
    if (what === "section") await rewriteSection(ctx, id, str(f, "heading"), str(f, "ask"));
    else if (what === "restore") await restoreVersion(ctx, id, str(f, "version"));
    else if (what === "send") {
      const { url } = await publishDraft(ctx, id, str(f, "to"));
      refresh(projectId);
      return { ok: "Sent as a draft. Open it there to check it and publish.", data: { url } };
    } else await setContentStatus(ctx, id, what);
    refresh(projectId);
  });
}
