"use client";
import { useState } from "react";
import { Input } from "./ui";

/** A searchable tick list. Without JavaScript it is a plain list of tick boxes. */
export function PromptPicker({
  prompts,
  chosen = [],
  legend,
  name = "prompt",
  max,
}: {
  prompts: { id: string; text: string; topic: string | null }[];
  chosen?: string[];
  legend: string;
  name?: string;
  max?: number;
}) {
  const [find, setFind] = useState("");
  const [picked, setPicked] = useState(() => new Set(chosen));
  const near = (t: string) => t.toLowerCase().includes(find.trim().toLowerCase());
  const sorted = [...prompts].sort((a, b) => Number(chosen.includes(b.id)) - Number(chosen.includes(a.id)));
  const toggle = (id: string) =>
    setPicked((was) => {
      const now = new Set(was);
      if (!now.delete(id)) now.add(id);
      return now;
    });
  return (
    <fieldset>
      <legend className="mb-1 font-medium">
        {legend} <span className="font-normal text-muted">({picked.size} chosen)</span>
      </legend>
      {prompts.length > 8 && (
        <Input
          name="find-prompt"
          aria-label="Find a prompt"
          placeholder="Find a prompt"
          className="mb-2"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        />
      )}
      <div className="max-h-64 overflow-y-auto rounded-control border border-line p-2">
        {sorted.map((p) => (
          <label key={p.id} className={near(`${p.text} ${p.topic ?? ""}`) ? "flex items-start gap-2 rounded-control px-2 py-1.5 hover:bg-sunk" : "hidden"}>
            <input
              type="checkbox"
              name={name}
              value={p.id}
              checked={picked.has(p.id)}
              disabled={Boolean(max && picked.size >= max && !picked.has(p.id))}
              onChange={() => toggle(p.id)}
              className="mt-1 size-4 shrink-0 accent-action"
            />
            <span>
              {p.text}
              {p.topic && <span className="ml-2 text-sm text-muted">{p.topic}</span>}
            </span>
          </label>
        ))}
        {!prompts.length && <p className="p-2 text-muted">Add some prompts first.</p>}
      </div>
    </fieldset>
  );
}
