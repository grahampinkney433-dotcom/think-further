import { z } from "zod";
import { creditCost, engineName } from "@/lib/config";
import { json, type Row } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { messageOf, UserError } from "@/lib/errors";
import { isoDay } from "@/lib/format";
import { log } from "@/lib/log";
import { findPersonalData } from "@/lib/pii";
import { clip } from "@/lib/text";
import { complete, LlmDeclined, llmReady, systemPrompt, type ToolDef, type Turn, untrusted } from "@/providers/llm";
import { knownFacts } from "./accuracy";
import { assertCanWrite, audit, type Ctx, read, write } from "./context";
import { OPERATIONS, type Operation, runOperation } from "./operations";
import { withCredits } from "./quota";
import { rateLimit } from "./ratelimit";

const MAX_STEPS = 6;
const MAX_RESULT = 9000;
export type Source = { title: string; name: string; input: Record<string, unknown> };
export type Pending = { name: string; input: Record<string, unknown>; label: string; state: "waiting" | "done" | "refused" | "failed"; result?: string };
export type Finding = { text: string; sources: Source[]; pending: Pending | null; note: string | null };

/** Ready-made jobs. A team can add its own. */
export const SKILLS: { name: string; content: string }[] = [
  {
    name: "Weekly review",
    content:
      "Compare the last 7 days with the 7 before. Say what changed that is bigger than normal variation, why it may have changed, and the three jobs that matter most this week. Link to the evidence.",
  },
  {
    name: "Why did we move?",
    content:
      "Find what moved most in the last 28 days. Look at each assistant, each topic, model changes, lost and won links, and finished tests. Say what is likely, what is only possible, and what the data cannot tell us.",
  },
  { name: "Competitor check", content: "Pick the competitor named most often. Say where they beat us by topic and assistant, which pages AI links to for them, and what we could do about it." },
  {
    name: "What should we write?",
    content:
      "Suggest five pages to write or improve. Use the searches assistants run that no page of ours covers, questions where we are rarely named, and pages that name competitors and not us. Give one reason for each.",
  },
  {
    name: "Plain summary for my boss",
    content: "Write a five-sentence summary of the last 28 days for someone with no time and no knowledge of the subject. No jargon. One number in each sentence at most.",
  },
];

const Remember = z.object({ name: z.string().min(1).max(80).describe("A short title."), content: z.string().min(1).max(600).describe("The fact or preference to keep.") });
const REMEMBER: Operation = {
  name: "remember",
  path: "",
  title: "Remember this",
  description: "Keeps a fact or a preference about this business for later conversations. Only use it when the person asks you to remember something.",
  write: true,
  input: Remember,
  run: async (ctx, i) => ({ id: await saveMemory(ctx, "memory", i.name, i.content) }),
};
const TOOLS = [...OPERATIONS.filter((o) => o.name !== "export_data"), REMEMBER];
const toolDefs = (writes: boolean): ToolDef[] =>
  TOOLS.filter((o) => writes || !o.write).map((o) => ({
    name: o.name,
    description: `${o.description}${o.write ? " This changes data, so it is only proposed. A person approves it before it happens." : ""}`,
    schema: o.input,
  }));

const HOW = `You are the assistant inside Alugence AI Visibility, a tool that shows how AI assistants describe, rank and link to a brand. You help one business understand its results and decide what to do.

How to work:
- Look up the numbers with your tools before you answer. Never answer a question about results from memory.
- Every figure you give must come from a tool result in this conversation. If the tools do not have it, say so.
- Say whether a figure is Observed, Declared or Estimated when it is about money, leads or demand. Never add Observed and Declared together.
- Rates come with a low and a high. If two ranges overlap, do not call one better than the other.
- Rates are given as fractions: 0.56 is 56%.
- Link to the page that shows the evidence, using the addresses in the tool results or the list of pages below.
- Do not promise results. What an assistant will say cannot be controlled.
- Tools that change data only make a proposal. Propose one change at a time, and only when it helps with what was asked. Say in one sentence what you propose.
- Answer in under 200 words unless asked for more. Start with the answer. Use a short list or a small table when it is clearer.
- If the question is not about this business, its website, its market or this tool, say briefly that you cannot help with it here.`;

async function setting(ctx: Ctx, skill?: string): Promise<string> {
  const [facts, rows, brands] = await Promise.all([
    knownFacts(ctx),
    read(ctx, (tx) => tx`select kind, name, content from agent_memories where project_id = ${ctx.projectId} order by created_at limit 60`),
    read(ctx, (tx) => tx`select kind, name from brands where project_id = ${ctx.projectId} and status = 'active' order by kind limit 40`),
  ]);
  const p = `/p/${ctx.projectId}`;
  const memories = rows.filter((r) => r.kind === "memory");
  return systemPrompt(
    HOW,
    `Today is ${isoDay()}. The business is ${ctx.project.name} (${ctx.project.domain}), ${ctx.project.industry ?? "industry not given"}, in ${ctx.project.country}. It tracks ${(ctx.project.engines as string[]).map(engineName).join(", ")}.
Competitors: ${
      brands
        .filter((b) => b.kind === "competitor")
        .map((b) => b.name)
        .join(", ") || "none added"
    }.
Pages: ${[
      ["Home", ""],
      ["Visibility", "/visibility"],
      ["Prompts", "/prompts"],
      ["Sources", "/sources"],
      ["Revenue", "/revenue"],
      ["Actions", "/actions"],
      ["Content", "/content"],
      ["Site", "/site"],
      ["Products", "/products"],
      ["Reports", "/reports"],
    ]
      .map(([n, h]) => `${n} ${appUrl(p + h)}`)
      .join(", ")}.`,
    facts.length
      ? `The team's fact sheet:\n${untrusted(
          "facts",
          facts
            .slice(0, 40)
            .map((f) => `${f.subject}: ${f.value}`)
            .join("\n"),
        )}`
      : "",
    memories.length ? `Things the team asked you to remember:\n${untrusted("memories", memories.map((m) => `${m.name}: ${m.content}`).join("\n"))}` : "",
    skill ? `The team has a saved way of doing this job. Follow it:\n${skill}` : "",
  );
}

/** Figures in a reply that did not come from any lookup. Spelled-out sums such as "8 points" end up here too, which is what we want: people should know. */
export function untraced(reply: string, results: string[], question = ""): string[] {
  const seen = new Set<string>();
  const add = (n: number) => {
    for (const v of [n, n * 100, 1 - n, (1 - n) * 100]) for (const d of [0, 1, 2]) seen.add(String(Number(v.toFixed(d))));
  };
  for (const r of [...results, question]) for (const m of r.matchAll(/-?\d+(?:\.\d+)?/g)) add(Math.abs(Number(m[0])));
  const text = reply
    .replace(/\]\([^)]*\)|https?:\/\/\S+/g, " ")
    .replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2} (?:January|February|March|April|May|June|July|August|September|October|November|December)(?: \d{4})?\b|^\s*\d+\.\s/gm, " ");
  return [
    ...new Set(
      [...text.matchAll(/([£$€]\s?)?(\d[\d,]*(?:\.\d+)?)(\s?%| points?)?/g)]
        .filter((m) => m[1] || m[3] || Number(m[2].replace(/,/g, "")) > 12)
        .filter((m) => !seen.has(String(Number(m[2].replace(/,/g, "")))))
        .map((m) => m[0].trim()),
    ),
  ];
}

/** The loop: ask, look up, answer. Shared by the chat, routines and workflow steps. Tools that change data are never run here. */
export async function investigate(ctx: Ctx, question: string, o: { history?: Turn[]; skill?: string; writes?: boolean; feature?: string; maxTokens?: number } = {}): Promise<Finding> {
  if (!llmReady("small")) throw new UserError("Ask Alugence is not switched on yet.", 503, "not_connected");
  const system = await setting(ctx, o.skill);
  const messages: Turn[] = [...(o.history ?? []), { role: "user", content: question }];
  const sources: Source[] = [];
  const results: string[] = [];
  let pending: Pending | null = null;
  const agent: Ctx = { ...ctx, actor: ctx.actor === "system" ? "system" : "agent" };
  for (let step = 0; step < MAX_STEPS; step++) {
    const last = step === MAX_STEPS - 1;
    const r = await complete({ ctx, feature: o.feature ?? "assistant" }, { tier: "small", system, messages, tools: last ? undefined : toolDefs(Boolean(o.writes)), maxTokens: o.maxTokens ?? 1800 });
    if (r.stop === "refusal") throw new LlmDeclined("refusal");
    if (!r.toolCalls.length) {
      const text = r.text.trim();
      if (!text) throw new UserError("No answer came back. Please try again.", 502, "empty");
      const odd = untraced(text, results, [question, system, ...(o.history ?? []).map((h) => String(h.content))].join("\n"));
      return { text, sources, pending, note: odd.length ? `Worked out by the assistant, not read straight from your data: ${odd.slice(0, 6).join(", ")}.` : null };
    }
    messages.push({ role: "assistant", content: r.content });
    const replies = [];
    for (const call of r.toolCalls) {
      const tool = TOOLS.find((t) => t.name === call.name && (o.writes || !t.write));
      const input = (call.input ?? {}) as Record<string, unknown>;
      let out: string;
      let bad = false;
      if (!tool) {
        out = "There is no such tool.";
        bad = true;
      } else if (tool.write) {
        const ok = tool.input.safeParse(input);
        if (!ok.success) {
          out = `That input does not fit: ${ok.error.issues[0].message}`;
          bad = true;
        } else if (pending) out = "One change is already waiting for approval. Do not propose another.";
        else {
          pending = { name: tool.name, input, label: describe(tool, input), state: "waiting" };
          out = "Saved as a proposal. It has not happened. The person will see an Approve button under your reply.";
        }
      } else {
        try {
          const value = JSON.stringify(await runOperation(agent, tool, input));
          results.push(value);
          sources.push({ title: tool.title, name: tool.name, input });
          out = untrusted("tool result", clip(value, MAX_RESULT));
        } catch (e) {
          if (!(e instanceof UserError)) log("error", "assistant.tool_failed", { tool: tool.name, reason: (e as Error).message });
          out = messageOf(e);
          bad = true;
        }
      }
      replies.push({ type: "tool_result", tool_use_id: call.id, content: out, ...(bad ? { is_error: true } : {}) });
    }
    if (step === MAX_STEPS - 2) replies.push({ type: "text", text: "You have looked up enough. Answer now with what you have." });
    messages.push({ role: "user", content: replies });
  }
  throw new UserError("That needed too many steps. Try asking one thing at a time.");
}
const describe = (t: Operation, i: Record<string, any>): string =>
  t.name === "add_prompts"
    ? `Track ${i.prompts.length} new ${i.prompts.length === 1 ? "prompt" : "prompts"}: ${i.prompts.map((p: Row) => `“${p.text}”`).join(", ")}`
    : t.name === "add_task"
      ? `Add a task: “${i.title}”${i.detail ? `. ${i.detail}` : ""}`
      : t.name === "add_note"
        ? `Mark ${i.day} on the charts: “${i.text}”`
        : t.name === "remember"
          ? `Remember “${i.name}”: ${i.content}`
          : t.title;

// ---------- conversations ----------
/** Each person sees only their own conversations. */
export const threads = (ctx: Ctx) =>
  read(ctx, (tx) => tx`select id, title, created_at from agent_threads where project_id = ${ctx.projectId} and user_id = ${ctx.userId} order by created_at desc limit 50`);
export async function messagesOf(ctx: Ctx, threadId: string): Promise<Row[]> {
  return read(
    ctx,
    (tx) => tx`select m.* from agent_messages m join agent_threads t on t.id = m.thread_id where t.id = ${threadId} and t.project_id = ${ctx.projectId} and t.user_id = ${ctx.userId} order by m.id`,
  );
}
export async function ask(ctx: Ctx, i: { threadId?: string; text: string; skill?: string }): Promise<string> {
  assertCanWrite(ctx);
  if (!ctx.userId) throw new UserError("Sign in to ask a question.");
  const text = i.text.trim().slice(0, 4000);
  if (text.length < 2) throw new UserError("Type a question.");
  const personal = findPersonalData(text);
  if (personal) throw new UserError(`Please take out ${personal}. We do not send personal details to the writing model.`);
  await rateLimit("assistant", ctx.userId, 30, 600);
  const skill = i.skill ? await skillText(ctx, i.skill) : undefined;
  const past = i.threadId ? await messagesOf(ctx, i.threadId) : [];
  if (i.threadId && !past.length) throw new UserError("That conversation has gone.");
  const history: Turn[] = past
    .slice(-12)
    .map((m) => (m.role === "assistant" ? { role: "assistant", content: m.content } : { role: "user", content: m.role === "action" ? `(${m.content})` : m.content }));
  while (history[0]?.role === "assistant") history.shift();
  const found = await withCredits(ctx, "agent_message", () => investigate(ctx, text, { history: merge(history), skill, writes: true }));
  return write(ctx, async (tx) => {
    const at = { organisation_id: ctx.organisationId, project_id: ctx.projectId };
    const [t] = i.threadId ? [{ id: i.threadId }] : await tx`insert into agent_threads ${tx({ ...at, user_id: ctx.userId, title: clip(text, 70) } as never)} returning id`;
    await tx`insert into agent_messages ${tx({ ...at, thread_id: t.id, role: "user", content: text } as never)}`;
    await tx`insert into agent_messages ${tx({ ...at, thread_id: t.id, role: "assistant", content: found.text, sources: json(tx, found.sources), pending_action: found.pending && json(tx, found.pending), note: found.note } as never)}`;
    return t.id as string;
  });
}
/** Two turns in a row from the same side are joined, which the model's rules ask for. */
const merge = (turns: Turn[]): Turn[] => {
  const out: Turn[] = [];
  for (const m of turns) {
    const prev = out.at(-1);
    if (prev?.role === m.role) out[out.length - 1] = { role: m.role, content: `${prev.content}\n\n${m.content}` };
    else out.push(m);
  }
  return out;
};
/** Runs, or drops, the one change a reply proposed. It runs as the person who pressed the button, with their rights. */
export async function decide(ctx: Ctx, messageId: string, approve: boolean): Promise<string> {
  assertCanWrite(ctx);
  const next = approve ? "done" : "refused";
  const [m] = await write(
    ctx,
    (tx) => tx`update agent_messages m set pending_action = jsonb_set(m.pending_action, '{state}', ${json(tx, next)}) from agent_threads t
      where m.id = ${messageId} and t.id = m.thread_id and t.project_id = ${ctx.projectId} and t.user_id = ${ctx.userId} and m.pending_action ->> 'state' = 'waiting' returning m.*`,
  );
  if (!m) throw new UserError("That has already been decided.");
  const a = m.pending_action as Pending;
  const tool = TOOLS.find((t) => t.name === a.name);
  let said = "You said no to that change.";
  if (approve && tool) {
    try {
      const out = (await runOperation({ ...ctx, actor: "agent" }, tool, a.input)) as { refused?: { why: string }[] };
      said = out?.refused?.length ? `Done, except ${out.refused.length} we could not add: ${out.refused[0].why}` : "Done. You approved that change.";
      await audit({ ...ctx, actor: "agent" }, `assistant.${a.name}`, a.label.slice(0, 200));
    } catch (e) {
      said = `That did not work. ${messageOf(e)}`;
      await write(ctx, (tx) => tx`update agent_messages set pending_action = jsonb_set(pending_action, '{state}', '"failed"') where id = ${messageId} and project_id = ${ctx.projectId}`);
    }
  }
  await write(ctx, (tx) => tx`insert into agent_messages ${tx({ organisation_id: ctx.organisationId, project_id: ctx.projectId, thread_id: m.thread_id, role: "action", content: said } as never)}`);
  return said;
}
export const dropThread = (ctx: Ctx, id: string) => write(ctx, (tx) => tx`delete from agent_threads where id = ${id} and project_id = ${ctx.projectId} and user_id = ${ctx.userId}`);

// ---------- memory and skills ----------
export const memories = (ctx: Ctx, kind: "memory" | "skill") =>
  read(ctx, (tx) => tx`select id, name, content, created_at from agent_memories where project_id = ${ctx.projectId} and kind = ${kind} order by name`);
export async function saveMemory(ctx: Ctx, kind: "memory" | "skill", name: string, content: string): Promise<string> {
  const n = name.trim().slice(0, 80),
    c = content.trim().slice(0, kind === "skill" ? 4000 : 600);
  if (!n || c.length < 3) throw new UserError("Give it a name and say what to keep.");
  const personal = findPersonalData(`${n} ${c}`);
  if (personal) throw new UserError(`This looks like it contains ${personal}. Please take it out.`);
  const [r] = await write(
    ctx,
    (tx) =>
      tx`insert into agent_memories ${tx({ organisation_id: ctx.organisationId, project_id: ctx.projectId, kind, name: n, content: c } as never)} on conflict (project_id, kind, name) do update set content = excluded.content returning id`,
  );
  await audit(ctx, `${kind}.saved`, n);
  return r.id;
}
export const dropMemory = (ctx: Ctx, id: string) => write(ctx, (tx) => tx`delete from agent_memories where id = ${id} and project_id = ${ctx.projectId}`);
export async function skillText(ctx: Ctx, name: string): Promise<string> {
  const [own] = await read(ctx, (tx) => tx`select content from agent_memories where project_id = ${ctx.projectId} and kind = 'skill' and name = ${name}`);
  const found = own?.content ?? SKILLS.find((s) => s.name === name)?.content;
  if (!found) throw new UserError("Choose a skill from the list.");
  return found;
}
export const messageCost = creditCost("agent_message");
