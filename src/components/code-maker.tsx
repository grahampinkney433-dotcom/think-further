"use client";
import type { ReactNode } from "react";
import { ActionForm, Copy, type FormAction } from "./form";

/** Shows generated code under the form that made it. */
export function CodeMaker({ action, children }: { action: FormAction; children: ReactNode }) {
  return (
    <ActionForm
      action={action}
      className="space-y-4"
      render={(s) =>
        s?.data?.code && (
          <div className="mt-3 space-y-3">
            {s.data.missing?.length > 0 && (
              <div>
                <p className="font-medium">Add these yourself. We could not find them on the page, so we left them out:</p>
                <ul className="list-disc pl-5">
                  {s.data.missing.map((m: string) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>
            )}
            <Copy text={s.data.code} />
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard */}
            <pre tabIndex={0} className="max-h-96 overflow-auto rounded-control bg-sunk p-3 text-sm">
              <code>{s.data.code}</code>
            </pre>
          </div>
        )
      }
    >
      {children}
    </ActionForm>
  );
}
