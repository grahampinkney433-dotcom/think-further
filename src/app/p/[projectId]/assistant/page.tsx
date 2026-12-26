import type { Metadata } from "next";
import { askAssistant, decideProposal, deleteChat, deleteMemory, keepMemory } from "@/app/actions/assistant";
import { ActionForm, Submit } from "@/components/form";
import { Badge, ButtonLink, Card, cx, Field, Input, More, Notice, PageHeader, Select, Stack, Textarea, TextLink } from "@/components/ui";
import { appUrl } from "@/lib/env";
import { ago, plural } from "@/lib/format";
import { toHtml } from "@/lib/markdown";
import { llmReady } from "@/providers/llm";
import { memories, messageCost, messagesOf, type Pending, SKILLS, type Source, threads } from "@/services/assistant";
import { isUuid, requireProject } from "@/services/auth";

export const metadata: Metadata = { title: "Ask Alugence" };
export const maxDuration = 300;
const TRY = ["Why did our mention rate change this month?", "Which three pages should we write next?", "Where does our closest competitor beat us?", "What are AI assistants getting wrong about us?"];

export default async function Assistant({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const [{ ctx }, q] = await Promise.all([requireProject(projectId), searchParams]);
  const chat = q.chat && isUuid(q.chat) ? q.chat : null;
  const can = ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only";
  const [list, messages, kept, skills] = await Promise.all([threads(ctx), chat ? messagesOf(ctx, chat) : [], memories(ctx, "memory"), memories(ctx, "skill")]);
  const here = `/p/${projectId}/assistant`;
  const names = [...new Set([...skills.map((s) => s.name as string), ...SKILLS.map((s) => s.name)])];
  return (
    <>
      <PageHeader title="Ask Alugence" intro="Ask about your results in plain words. It looks up your own numbers before it answers.">
        {chat && (
          <ButtonLink variant="secondary" href={here}>
            New conversation
          </ButtonLink>
        )}
      </PageHeader>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Stack>
          {!llmReady("small") && <Notice tone="warn">Ask Alugence is not switched on yet.</Notice>}
          {messages.length > 0 && (
            <ol className="space-y-4" aria-label="Conversation">
              {messages.map((m, i) => (
                <li key={m.id} id={i === messages.length - 1 ? "latest" : undefined}>
                  {m.role === "user" ? (
                    <div className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-card bg-beam-soft p-4">
                      <span className="sr-only">You: </span>
                      {m.content}
                    </div>
                  ) : m.role === "action" ? (
                    <p className="text-center text-sm text-muted">{m.content}</p>
                  ) : (
                    <Reply projectId={projectId} m={m as never} can={can} />
                  )}
                </li>
              ))}
            </ol>
          )}
          {can ? (
            <Card>
              <ActionForm action={askAssistant.bind(null, projectId, chat)} className="space-y-3" key={messages.length}>
                <Field label={messages.length ? "Your reply" : "Your question"} name="text">
                  <Textarea name="text" rows={3} required maxLength={4000} placeholder={messages.length ? "" : TRY[0]} />
                </Field>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <Field label="Use a skill" name="skill" className="w-56">
                    <Select name="skill" options={[{ value: "", label: "None" }, ...names.map((n) => ({ value: n, label: n }))]} />
                  </Field>
                  <span className="flex items-center gap-3">
                    <span className="text-sm text-muted">Uses {plural(messageCost, "credit")}</span>
                    <Submit pending="Looking things up…">Ask</Submit>
                  </span>
                </div>
              </ActionForm>
              {!messages.length && (
                <div className="mt-5 border-t border-line pt-4">
                  <p className="mb-2 text-sm text-muted">People ask things like:</p>
                  <ul className="space-y-1">
                    {TRY.map((t) => (
                      <li key={t}>“{t}”</li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          ) : (
            <Notice>{ctx.organisation.is_demo ? "Questions are switched off in the demo workspace." : "Your role can read here, but cannot ask questions."}</Notice>
          )}
          <p className="text-sm text-muted">Answers are written by AI and can be wrong. Open the evidence before you act on a number.</p>
        </Stack>
        <Stack>
          <Card title="Your conversations" note="Only you can see these.">
            {list.length ? (
              <ul className="space-y-1">
                {list.map((t) => (
                  <li key={t.id} className="flex items-start justify-between gap-2">
                    <TextLink href={`${here}?chat=${t.id}`} aria-current={t.id === chat ? "page" : undefined} className={cx("min-w-0 truncate", t.id === chat && "font-semibold")}>
                      {t.title}
                    </TextLink>
                    <span className="whitespace-nowrap text-sm text-muted">{ago(t.created_at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">None yet.</p>
            )}
            {chat && messages.length > 0 && can && (
              <ActionForm action={deleteChat.bind(null, projectId, chat)} className="mt-3">
                <Submit small variant="quiet" confirm="Delete this conversation?">
                  Delete this one
                </Submit>
              </ActionForm>
            )}
          </Card>
          <Keep
            projectId={projectId}
            kind="memory"
            title="What it remembers"
            note="Facts and preferences for this project, shared with your team. It also reads your fact sheet."
            rows={kept as never}
            can={can}
            max={600}
          />
          <Keep projectId={projectId} kind="skill" title="Your skills" note="A saved way of doing a job. Pick it when you ask, or use it in a routine." rows={skills as never} can={can} max={4000} />
        </Stack>
      </div>
    </>
  );
}
function Reply({ projectId, m, can }: { projectId: string; can: boolean; m: { id: string; content: string; sources: Source[]; note: string | null; pending_action: Pending | null } }) {
  const a = m.pending_action;
  return (
    <Card>
      <span className="sr-only">Alugence: </span>
      <div className="prose-answer" dangerouslySetInnerHTML={{ __html: toHtml(m.content).replaceAll(appUrl("/"), "/") }} />
      {m.note && <p className="mt-3 text-sm text-warn">{m.note}</p>}
      {m.sources.length > 0 && (
        <More summary={`What it looked up (${m.sources.length})`}>
          <ul className="space-y-1 text-sm">
            {m.sources.map((s, i) => (
              <li key={i}>
                {s.title}
                {Object.keys(s.input).length > 0 && (
                  <span className="text-muted">
                    :{" "}
                    {Object.entries(s.input)
                      .map(([k, v]) => `${k.replace(/_/g, " ")} ${typeof v === "object" ? JSON.stringify(v) : v}`)
                      .join(", ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </More>
      )}
      {a && (
        <div className="mt-4 rounded-control border border-line bg-sunk p-4">
          <p className="font-semibold">
            Suggested change{" "}
            {a.state !== "waiting" && (
              <Badge tone={a.state === "done" ? "good" : a.state === "failed" ? "bad" : "neutral"}>{{ done: "Done", refused: "Turned down", failed: "Did not work" }[a.state]}</Badge>
            )}
          </p>
          <p className="mt-1">{a.label}</p>
          {a.state === "waiting" && can && (
            <ActionForm action={decideProposal.bind(null, projectId, m.id)} className="mt-3">
              <div className="flex gap-2">
                <Submit small name="do" value="yes">
                  Approve
                </Submit>
                <Submit small variant="secondary" name="do" value="no">
                  No thanks
                </Submit>
              </div>
            </ActionForm>
          )}
        </div>
      )}
    </Card>
  );
}
function Keep({
  projectId,
  kind,
  title,
  note,
  rows,
  can,
  max,
}: {
  projectId: string;
  kind: "memory" | "skill";
  title: string;
  note: string;
  rows: { id: string; name: string; content: string }[];
  can: boolean;
  max: number;
}) {
  return (
    <Card title={title} note={note}>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id}>
            <p className="font-medium">{r.name}</p>
            <p className="line-clamp-3 text-sm text-muted">{r.content}</p>
            {can && (
              <ActionForm action={deleteMemory.bind(null, projectId, r.id)}>
                <Submit small variant="quiet" confirm={`Remove “${r.name}”?`} className="-ml-2">
                  Remove
                </Submit>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
      {can && (
        <More summary={kind === "memory" ? "Add something" : "Add a skill"}>
          <ActionForm action={keepMemory.bind(null, projectId, kind)} resetOnOk className="space-y-3">
            <Field label="Name" name={`${kind}-name`}>
              <Input id={`${kind}-name`} name="name" required maxLength={80} />
            </Field>
            <Field label={kind === "memory" ? "What to remember" : "How to do it"} name={`${kind}-content`}>
              <Textarea id={`${kind}-content`} name="content" rows={kind === "memory" ? 3 : 6} required maxLength={max} />
            </Field>
            <Submit small>Save</Submit>
          </ActionForm>
        </More>
      )}
    </Card>
  );
}
