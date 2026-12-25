"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Question, scoreContent, type Term } from "@/lib/content-score";
import { Badge, Button, Card, cx, Input, Meter, Notice, Textarea } from "./ui";

type Save = (title: string, body: string) => Promise<{ score?: number; error?: string }>;
/** Writes Markdown on the left and scores it as you type. The same sums run on the server when it is saved. */
export function Editor({
  title,
  body,
  terms,
  questions,
  banned,
  answers,
  locked,
  save,
}: {
  title: string;
  body: string;
  terms: Term[];
  questions: Question[];
  banned: string[];
  answers: number;
  locked: boolean;
  save: Save;
}) {
  const [t, setT] = useState(title);
  const [b, setB] = useState(body);
  const [state, setState] = useState<{ busy?: boolean; error?: string; at?: string }>({});
  const saved = useRef({ title, body });
  const dirty = t !== saved.current.title || b !== saved.current.body;
  const s = useMemo(() => scoreContent({ body: b, terms, questions, banned }), [b, terms, questions, banned]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const onSave = async () => {
    setState({ busy: true });
    const r = await save(t, b);
    if (!r.error) saved.current = { title: t, body: b };
    setState(r.error ? { error: r.error } : { at: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) });
  };
  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[2fr_1fr]">
      <div className="min-w-0 space-y-3">
        <label className="block font-medium" htmlFor="content-title">
          Title
        </label>
        <Input name="content-title" value={t} onChange={(e) => setT(e.target.value)} readOnly={locked} maxLength={200} />
        <label className="block font-medium" htmlFor="content-body">
          Text
        </label>
        <Textarea name="content-body" value={b} onChange={(e) => setB(e.target.value)} readOnly={locked} rows={28} className="font-mono text-sm leading-relaxed" aria-describedby="editor-help" />
        <p id="editor-help" className="text-sm text-muted">
          Use # for the title, ## for headings, - for lists and **two stars** for bold.
        </p>
        {!locked && (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={onSave} disabled={state.busy || !dirty}>
              {state.busy ? "Saving…" : "Save"}
            </Button>
            <p aria-live="polite" className="text-sm text-muted">
              {dirty ? "You have changes that are not saved." : state.at ? `Saved at ${state.at}.` : ""}
            </p>
          </div>
        )}
        {state.error && <Notice tone="bad">{state.error}</Notice>}
      </div>
      <div className="min-w-0 space-y-4">
        <Card title="Content score" note="How well this covers what people ask. It is a guide to the writing, not a forecast of AI mentions.">
          <p className="font-display text-5xl font-semibold text-beam" aria-live="off">
            {s.score}
            <span className="text-lg text-muted"> / 100</span>
          </p>
          <p className="mt-1 text-sm text-muted">{s.words.toLocaleString("en-GB")} words</p>
          <ul className="mt-4 space-y-3">
            {s.parts.map((p) => (
              <li key={p.key}>
                <div className="mb-1 flex justify-between gap-2 text-sm">
                  <span>{p.label}</span>
                  <span className="text-muted">
                    {p.points} of {p.out}
                  </span>
                </div>
                <Meter value={p.points} max={p.out} label={p.label} />
              </li>
            ))}
          </ul>
          {s.todo.length > 0 && (
            <>
              <h3 className="mt-4 font-medium">To raise it</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                {s.todo.slice(0, 3).map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </>
          )}
        </Card>
        {s.questions.length > 0 && (
          <Card title="Questions to answer" note="From your prompts, the searches AI ran, and your customers.">
            <ul className="space-y-1.5 text-sm">
              {s.questions.map((q) => (
                <li key={q.text} className="flex items-start gap-2">
                  <Badge tone={q.covered ? "good" : "neutral"}>{q.covered ? "Yes" : "Not yet"}</Badge>
                  <span>{q.text}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {s.terms.length > 0 && (
          <Card title="Topics AI brings up" note={`Phrases found in at least a fifth of the ${answers} answers we read. Use the ones that fit. Do not force them in.`}>
            <ul className="flex flex-wrap gap-1.5 text-sm">
              {s.terms.map((x) => (
                <li key={x.term} className={cx("rounded-full border px-2 py-0.5", x.used ? "border-good bg-good-soft text-good" : "border-line")}>
                  {x.used && <span aria-hidden="true">✓ </span>}
                  {x.term}
                  <span className="sr-only">{x.used ? ", used" : ", not used"}</span> <span className="opacity-70">{x.answers}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
