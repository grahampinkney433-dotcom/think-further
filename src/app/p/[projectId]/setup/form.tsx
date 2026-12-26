"use client";
import { useEffect, useState } from "react";
import { completeSetup, lookAtSite } from "@/app/actions/project";
import { ActionForm, Submit } from "@/components/form";
import { Card, Field, Input, Notice, PageHeader, Stack } from "@/components/ui";
import type { Discovery } from "@/services/discovery";

const Remove = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-label={`Remove ${label}`} className="min-h-10 rounded-control border border-control px-3 hover:bg-sunk">
    Remove
  </button>
);
const Add = ({ children, onClick }: { children: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="mt-3 min-h-10 rounded-control border border-control px-4 font-medium hover:bg-sunk">
    {children}
  </button>
);

/** Reads the website, then lets the person correct every guess before anything is saved. */
export function SetupForm({ projectId, domain, limit }: { projectId: string; domain: string; limit: number }) {
  const [found, setFound] = useState<Discovery | null>(null);
  const [rivals, setRivals] = useState<{ id: number; name: string; domain: string }[]>([]);
  const [prompts, setPrompts] = useState<{ id: number; text: string; topic: string }[]>([]);
  const [next, setNext] = useState(1000);
  useEffect(() => {
    let live = true;
    lookAtSite(projectId)
      .catch(
        (): Discovery => ({
          brand: "",
          aliases: [],
          industry: "",
          summary: "",
          competitors: [],
          prompts: [],
          source: "none",
          note: "We could not read your website, so please fill this in yourself.",
        }),
      )
      .then((d) => {
        if (!live) return;
        setRivals((d.competitors.length ? d.competitors : [{ name: "", domain: "" }]).map((c, id) => ({ id, ...c })));
        setPrompts((d.prompts.length ? d.prompts.slice(0, limit) : [{ text: "", topic: "" }]).map((p, id) => ({ id, ...p })));
        setFound(d);
      });
    return () => {
      live = false;
    };
  }, [projectId, limit]);

  if (!found)
    return (
      <div className="mx-auto max-w-lg py-20 text-center" role="status">
        <h1 className="text-3xl">Reading {domain}</h1>
        <p className="mt-3 text-muted">We are working out what you sell, who you compete with and what customers might ask. This takes about 10 seconds.</p>
        <div className="mx-auto mt-8 h-1.5 w-56 overflow-hidden rounded-full bg-sunk">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-beam" />
        </div>
      </div>
    );
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Check what we found" intro="Change anything that looks wrong. You can edit all of this later." />
      <ActionForm action={completeSetup.bind(null, projectId)} className="space-y-5">
        <Stack>
          {found.note && <Notice tone="warn">{found.note}</Notice>}
          <Card title="Your brand" note={found.summary || undefined}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Brand name" name="brand">
                <Input name="brand" required defaultValue={found.brand} />
              </Field>
              <Field label="What you do" name="industry">
                <Input name="industry" defaultValue={found.industry} placeholder="Coffee subscriptions" />
              </Field>
              <Field label="Other names people use" name="aliases" hint="Separate with commas." className="sm:col-span-2">
                <Input name="aliases" defaultValue={found.aliases.join(", ")} />
              </Field>
            </div>
          </Card>
          <Card title="Your competitors" note="Add as many as you like. They cost nothing extra.">
            <ul className="space-y-2">
              {rivals.map((r) => (
                <li key={r.id} className="flex flex-wrap gap-2 max-sm:border-b max-sm:border-line max-sm:pb-3">
                  <input name="competitor" defaultValue={r.name} aria-label="Competitor name" placeholder="Name" className="field min-w-0 basis-full sm:flex-1 sm:basis-0" />
                  <input name="competitor_site" defaultValue={r.domain} aria-label="Competitor website" placeholder="website.com" className="field min-w-0 flex-1" />
                  <Remove label={r.name || "competitor"} onClick={() => setRivals(rivals.filter((x) => x.id !== r.id))} />
                </li>
              ))}
            </ul>
            <Add
              onClick={() => {
                setRivals([...rivals, { id: next, name: "", domain: "" }]);
                setNext(next + 1);
              }}
            >
              Add a competitor
            </Add>
          </Card>
          <Card title="Questions to track" note={`We ask AI assistants these every day. Your plan covers ${limit}. Leave out names and other personal details.`}>
            <ul className="space-y-2">
              {prompts.map((p) => (
                <li key={p.id} className="flex gap-2">
                  <input name="prompt" defaultValue={p.text} aria-label="Question" className="field min-w-0 flex-1" maxLength={500} />
                  <input type="hidden" name="topic" value={p.topic} />
                  <Remove label={p.text || "question"} onClick={() => setPrompts(prompts.filter((x) => x.id !== p.id))} />
                </li>
              ))}
            </ul>
            {prompts.length < limit && (
              <Add
                onClick={() => {
                  setPrompts([...prompts, { id: next, text: "", topic: "" }]);
                  setNext(next + 1);
                }}
              >
                Add a question
              </Add>
            )}
          </Card>
        </Stack>
        <Submit pending="Starting your first checks…">Start tracking</Submit>
      </ActionForm>
    </div>
  );
}
