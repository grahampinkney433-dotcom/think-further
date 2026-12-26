"use client";
import { useState } from "react";
import { ActionForm, type FormAction, Submit } from "./form";
import { Button, Card, Field, Input, Select, Textarea } from "./ui";

type W = { key: string; metric?: string; title?: string; text?: string };
type Row = W & { id: number };
/** Blocks move with buttons, not only by dragging, so it works with a keyboard and on a phone. */
export function DashboardEditor({
  action,
  name,
  widgets,
  filter,
  choices,
  metrics,
}: {
  action: FormAction;
  name: string;
  widgets: W[];
  filter: Record<string, string | undefined>;
  choices: { key: string; name: string; help: string; metric?: boolean }[];
  metrics: { value: string; label: string }[];
}) {
  const [rows, setRows] = useState<Row[]>(widgets.map((w, id) => ({ ...w, id })));
  const [next, setNext] = useState(widgets.length);
  const [said, setSaid] = useState("");
  const of = (key: string) => choices.find((c) => c.key === key);
  const add = (key: string) => {
    setRows([...rows, { key, id: next }]);
    setNext(next + 1);
    setSaid(`${of(key)?.name} added at the end.`);
  };
  const move = (i: number, by: number) => {
    const list = [...rows];
    const [r] = list.splice(i, 1);
    list.splice(i + by, 0, r);
    setRows(list);
    setSaid(`${of(r.key)?.name} is now number ${i + by + 1} of ${rows.length}.`);
  };
  const set = (id: number, v: Partial<W>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...v } : r)));
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card title="Layout">
        <ActionForm action={action} className="space-y-4">
          <input type="hidden" name="config" value={JSON.stringify({ filter, widgets: rows.map(({ id: _, ...w }) => w) })} />
          <Field label="Name" name="name">
            <Input name="name" defaultValue={name} required maxLength={80} />
          </Field>
          <p className="sr-only" aria-live="polite">
            {said}
          </p>
          {rows.length === 0 && <p className="text-muted">Nothing here yet. Add a block from the list.</p>}
          <ol className="space-y-3">
            {rows.map((r, i) => (
              <li key={r.id} className="rounded-control border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {i + 1}. {of(r.key)?.name}
                  </span>
                  <span className="flex gap-1">
                    <Button type="button" small variant="quiet" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${of(r.key)?.name} up`}>
                      ↑
                    </Button>
                    <Button type="button" small variant="quiet" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${of(r.key)?.name} down`}>
                      ↓
                    </Button>
                    <Button type="button" small variant="quiet" onClick={() => setRows(rows.filter((x) => x.id !== r.id))} aria-label={`Remove ${of(r.key)?.name}`}>
                      Remove
                    </Button>
                  </span>
                </div>
                {of(r.key)?.metric && (
                  <Field label="Measure" name={`m${r.id}`} className="mt-3 max-w-xs">
                    <Select name={`m${r.id}`} options={metrics} value={r.metric ?? "mentionRate"} onChange={(e) => set(r.id, { metric: e.target.value })} />
                  </Field>
                )}
                {r.key === "text" && (
                  <div className="mt-3 space-y-3">
                    <Field label="Heading" name={`h${r.id}`}>
                      <Input name={`h${r.id}`} value={r.title ?? ""} maxLength={120} onChange={(e) => set(r.id, { title: e.target.value })} />
                    </Field>
                    <Field label="Your words" name={`t${r.id}`}>
                      <Textarea name={`t${r.id}`} rows={4} value={r.text ?? ""} maxLength={3000} onChange={(e) => set(r.id, { text: e.target.value })} />
                    </Field>
                  </div>
                )}
              </li>
            ))}
          </ol>
          <Submit pending="Saving…">Save dashboard</Submit>
        </ActionForm>
      </Card>
      <Card title="Add a block">
        <ul className="space-y-1">
          {choices.map((c) => (
            <li key={c.key}>
              <button type="button" onClick={() => add(c.key)} className="w-full rounded-control px-2 py-2 text-left hover:bg-sunk">
                <span className="font-medium text-link">+ {c.name}</span>
                <span className="block text-sm text-muted">{c.help}</span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
