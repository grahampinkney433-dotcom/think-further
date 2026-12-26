"use client";
import { useState } from "react";
import type { Step, Trigger } from "@/services/workflows";
import { ActionForm, type FormAction, Submit } from "./form";
import { Button, Card, Field, Input, Select, Textarea } from "./ui";

type Any = { kind: Step["kind"]; [k: string]: any };
type Item = Any & { id: number };
type Choice = { value: string; label: string };
/** Steps move with buttons, so it works with a keyboard and on a phone. */
export function WorkflowEditor({
  action,
  name,
  trigger: first,
  steps,
  kinds,
  events,
  skills,
  prompts,
  people,
  content,
  credits,
}: {
  action: FormAction;
  name: string;
  trigger: Trigger;
  steps: Any[];
  kinds: { kind: Step["kind"]; name: string; help: string }[];
  events: Choice[];
  skills: string[];
  prompts: Choice[];
  people: Choice[];
  content: Choice[];
  credits: Record<string, number>;
}) {
  const [list, setList] = useState<Item[]>(steps.map((s, id) => ({ ...s, id })));
  const [next, setNext] = useState(steps.length);
  const [trigger, setTrigger] = useState<any>(first);
  const [columns, setColumns] = useState(first.type === "manual" ? first.columns.join(", ") : "");
  const [said, setSaid] = useState("");
  const nameOf = (k: string) => kinds.find((x) => x.kind === k)?.name ?? k;
  const add = (kind: Step["kind"]) => {
    const start: Record<string, any> = {
      look_up: { ask: "" },
      write: { ask: "" },
      content: { type: "brief", promptIds: [] },
      audit_page: { url: "" },
      approve: {},
      email: { to: [], subject: name || "" },
      notify: {},
      task: { title: "" },
    };
    setList([...list, { kind, ...start[kind], id: next }]);
    setNext(next + 1);
    setSaid(`${nameOf(kind)} added as step ${list.length + 1}.`);
  };
  const move = (i: number, by: number) => {
    const l = [...list];
    const [s] = l.splice(i, 1);
    l.splice(i + by, 0, s);
    setList(l);
    setSaid(`${nameOf(s.kind)} is now step ${i + by + 1}.`);
  };
  const set = (id: number, v: Record<string, any>) => setList(list.map((s) => (s.id === id ? { ...s, ...v } : s)));
  const plan = {
    trigger:
      trigger.type === "manual"
        ? {
            type: "manual",
            columns: columns
              .split(",")
              .map((c) => c.trim())
              .filter(Boolean),
          }
        : trigger,
    steps: list.map(({ id: _, ...s }) => s),
  };
  const total = list.reduce((n, s) => n + (credits[s.kind === "content" ? `content:${s.type}` : s.kind] ?? 0), 0);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <ActionForm action={action} className="space-y-4">
        <input type="hidden" name="plan" value={JSON.stringify(plan)} />
        <Card title="1. When it runs">
          <div className="space-y-4">
            <Field label="Name" name="name">
              <Input name="name" defaultValue={name} required maxLength={100} />
            </Field>
            <Field label="Start it" name="start">
              <Select
                name="start"
                value={trigger.type}
                onChange={(e) => setTrigger({ manual: { type: "manual" }, schedule: { type: "schedule", every: "week" }, event: { type: "event", event: events[0].value } }[e.target.value])}
                options={[
                  { value: "manual", label: "When someone presses Run" },
                  { value: "schedule", label: "On a schedule" },
                  { value: "event", label: "When something happens" },
                ]}
              />
            </Field>
            {trigger.type === "manual" && (
              <Field label="Columns" name="columns" hint="Optional. Names with commas between them, such as Page, Topic. You then paste a grid, and it runs once for each row.">
                <Input name="columns" value={columns} onChange={(e) => setColumns(e.target.value)} />
              </Field>
            )}
            {trigger.type === "schedule" && (
              <Field label="How often" name="every">
                <Select
                  name="every"
                  value={trigger.every}
                  onChange={(e) => setTrigger({ type: "schedule", every: e.target.value })}
                  options={[
                    { value: "day", label: "Every morning" },
                    { value: "week", label: "Every Monday morning" },
                    { value: "month", label: "On the 1st of each month" },
                  ]}
                />
              </Field>
            )}
            {trigger.type === "event" && (
              <Field label="What starts it" name="event" hint="Your steps can use {{event}}, {{detail}} and {{link}}.">
                <Select name="event" value={trigger.event} onChange={(e) => setTrigger({ type: "event", event: e.target.value })} options={events} />
              </Field>
            )}
          </div>
        </Card>
        <Card title="2. What it does" note={total ? `Uses ${total} action credits each time.` : "Uses no action credits."}>
          <p className="sr-only" aria-live="polite">
            {said}
          </p>
          {!list.length && <p className="text-muted">No steps yet. Add one from the list.</p>}
          <ol className="space-y-3">
            {list.map((s, i) => (
              <li key={s.id} className="rounded-control border border-line p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    Step {i + 1}. {nameOf(s.kind)}
                  </span>
                  <span className="flex gap-1">
                    <Button type="button" small variant="quiet" disabled={!i} onClick={() => move(i, -1)} aria-label={`Move step ${i + 1} up`}>
                      ↑
                    </Button>
                    <Button type="button" small variant="quiet" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label={`Move step ${i + 1} down`}>
                      ↓
                    </Button>
                    <Button type="button" small variant="quiet" onClick={() => setList(list.filter((x) => x.id !== s.id))} aria-label={`Remove step ${i + 1}`}>
                      Remove
                    </Button>
                  </span>
                </div>
                <div className="mt-3 space-y-3">
                  {s.kind === "content" && (
                    <>
                      <Field label="What to make" name={`type${s.id}`}>
                        <Select name={`type${s.id}`} value={s.type} onChange={(e) => set(s.id, { type: e.target.value })} options={content} />
                      </Field>
                      <Field label="Prompts it should help with" name={`p${s.id}`} hint="Hold Ctrl or Cmd to choose more than one.">
                        <select id={`p${s.id}`} multiple size={5} className="field" value={s.promptIds} onChange={(e) => set(s.id, { promptIds: [...e.target.selectedOptions].map((o) => o.value) })}>
                          {prompts.map((p) => (
                            <option key={p.value} value={p.value}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </>
                  )}
                  {(s.kind === "audit_page" || s.kind === "content") && (
                    <Field label={s.kind === "content" ? "Page to work from (optional)" : "Page address"} name={`u${s.id}`}>
                      <Input name={`u${s.id}`} value={s.url ?? ""} placeholder="https://… or {{Page}}" onChange={(e) => set(s.id, { url: e.target.value || undefined })} />
                    </Field>
                  )}
                  {["look_up", "write", "content", "approve"].includes(s.kind) && (
                    <Field
                      label={{ look_up: "What to look up", write: "What to write", content: "Notes (optional)", approve: "What should they check? (optional)" }[s.kind as "write"]}
                      name={`a${s.id}`}
                    >
                      <Textarea
                        name={`a${s.id}`}
                        rows={s.kind === "approve" ? 2 : 3}
                        value={s.ask ?? ""}
                        onChange={(e) => set(s.id, { ask: e.target.value || (s.kind === "look_up" || s.kind === "write" ? "" : undefined) })}
                      />
                    </Field>
                  )}
                  {s.kind === "look_up" && (
                    <Field label="Use a skill (optional)" name={`s${s.id}`}>
                      <Select
                        name={`s${s.id}`}
                        value={s.skill ?? ""}
                        onChange={(e) => set(s.id, { skill: e.target.value || undefined })}
                        options={[{ value: "", label: "None" }, ...skills.map((x) => ({ value: x, label: x }))]}
                      />
                    </Field>
                  )}
                  {s.kind === "email" && (
                    <>
                      <Field label="Send to" name={`to${s.id}`} hint="Email addresses with commas between them.">
                        <Input
                          name={`to${s.id}`}
                          defaultValue={s.to.join(", ")}
                          onChange={(e) =>
                            set(s.id, {
                              to: e.target.value
                                .split(",")
                                .map((x) => x.trim())
                                .filter(Boolean),
                            })
                          }
                        />
                      </Field>
                      <Field label="Subject" name={`j${s.id}`}>
                        <Input name={`j${s.id}`} value={s.subject} maxLength={150} onChange={(e) => set(s.id, { subject: e.target.value })} />
                      </Field>
                    </>
                  )}
                  {s.kind === "task" && (
                    <>
                      <Field label="Task" name={`t${s.id}`}>
                        <Input name={`t${s.id}`} value={s.title} maxLength={200} onChange={(e) => set(s.id, { title: e.target.value })} />
                      </Field>
                      <Field label="Who does it" name={`o${s.id}`}>
                        <Select name={`o${s.id}`} value={s.ownerId ?? ""} onChange={(e) => set(s.id, { ownerId: e.target.value || null })} options={[{ value: "", label: "Nobody yet" }, ...people]} />
                      </Field>
                    </>
                  )}
                  {s.kind === "notify" && <p className="text-muted">Sends the last result to every Slack and webhook address in workspace settings.</p>}
                </div>
              </li>
            ))}
          </ol>
        </Card>
        <Submit pending="Saving…">Save workflow</Submit>
      </ActionForm>
      <Card title="Add a step">
        <ul className="space-y-1">
          {kinds.map((k) => (
            <li key={k.kind}>
              <button type="button" onClick={() => add(k.kind)} disabled={list.length >= 8} className="w-full rounded-control px-2 py-2 text-left hover:bg-sunk">
                <span className="font-medium text-link">+ {k.name}</span>
                <span className="block text-sm text-muted">{k.help}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted">
          In any box, <code className="font-mono">{"{{result}}"}</code> puts in the last step's result, <code className="font-mono">{"{{step 1}}"}</code> an earlier one, and a column name in double
          brackets puts in that column.
        </p>
      </Card>
    </div>
  );
}
