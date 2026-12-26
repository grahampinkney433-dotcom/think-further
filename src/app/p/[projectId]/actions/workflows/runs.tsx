import { decideRunNow, tryAgain } from "@/app/actions/workflows";
import { ActionForm, Submit } from "@/components/form";
import { Badge, Input, More, Table, Td, TextLink, type Tone } from "@/components/ui";
import type { Row } from "@/lib/db";
import { ago } from "@/lib/format";
import { toHtml } from "@/lib/markdown";
import { type Output, STEPS, type Step } from "@/services/workflows";

const STATUS: Record<string, [Tone, string]> = {
  queued: ["neutral", "Waiting to start"],
  running: ["beam", "Running"],
  waiting_approval: ["warn", "Needs approval"],
  done: ["good", "Done"],
  failed: ["bad", "Failed"],
  rejected: ["neutral", "Turned down"],
};
export const RunBadge = ({ status }: { status: string }) => <Badge tone={STATUS[status][0]}>{STATUS[status][1]}</Badge>;
const inputs = (r: Row) => Object.entries(r.input as Record<string, string>).filter(([k]) => k !== "link");

export function Decide({ projectId, id }: { projectId: string; id: string }) {
  return (
    <ActionForm action={decideRunNow.bind(null, projectId, id)} className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input id={`note-${id}`} name="note" aria-label="Note (optional)" placeholder="Note (optional)" maxLength={500} className="w-56 py-1" />
        <Submit small name="do" value="yes">
          Approve
        </Submit>
        <Submit small variant="secondary" name="do" value="no">
          Stop here
        </Submit>
      </div>
    </ActionForm>
  );
}
/** One run, with each step's result. */
export function Run({ projectId, r, can }: { projectId: string; r: Row; can: boolean }) {
  const outputs = r.outputs as Output[];
  const made = outputs.filter((o) => !["approve", "email", "notify", "task"].includes(o.kind)).at(-1);
  const ask = r.status === "waiting_approval" ? (r.plan as (Step & { ask?: string })[])[r.step]?.ask : null;
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <p className="flex flex-wrap items-center gap-2">
        <RunBadge status={r.status} />
        <span className="font-medium">{r.workflow}</span>
        <span className="text-sm text-muted">{ago(r.created_at)}</span>
      </p>
      {inputs(r).length > 0 && (
        <p className="mt-1 text-sm text-muted">
          {inputs(r)
            .map(([k, v]) => `${k}: ${v}`)
            .join(". ")}
        </p>
      )}
      {r.error && <p className="mt-2 text-bad">{r.error}</p>}
      {ask && <p className="mt-2">{ask}</p>}
      {made && (
        <details className="mt-2" open={r.status === "waiting_approval" || undefined}>
          <summary className="text-sm font-medium text-link">{made.title}</summary>
          <div className="prose-answer mt-2 max-h-96 overflow-auto rounded-control bg-sunk p-4" dangerouslySetInnerHTML={{ __html: toHtml(made.text) }} />
          {made.link && <TextLink href={made.link}>Open it</TextLink>}
        </details>
      )}
      <More summary={`Steps (${outputs.length} of ${(r.plan as Step[]).length})`}>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          {outputs.map((o, i) => (
            <li key={i}>
              {STEPS[o.kind].name}: {o.title}
              {o.kind === "approve" && r.decided_by && ` by ${r.decided_by}`}
              {o.kind === "approve" && r.note && ` (“${r.note}”)`}
            </li>
          ))}
        </ol>
      </More>
      {can && r.status === "waiting_approval" && <Decide projectId={projectId} id={r.id} />}
      {can && r.status === "failed" && (
        <ActionForm action={tryAgain.bind(null, projectId, r.id)} className="mt-2">
          <Submit small variant="secondary">
            Try again
          </Submit>
        </ActionForm>
      )}
    </li>
  );
}
/** A batch as a grid: one row for each run. */
export function RunGrid({ projectId, runs, can }: { projectId: string; runs: Row[]; can: boolean }) {
  const columns = [...new Set(runs.flatMap((r) => Object.keys(r.input)))];
  return (
    <Table caption="Batch results" head={[...columns, "Status", "Result", ""]}>
      {[...runs].reverse().map((r) => {
        const made = (r.outputs as Output[]).filter((o) => !["approve", "email", "notify", "task"].includes(o.kind)).at(-1);
        return (
          <tr key={r.id}>
            {columns.map((c) => (
              <Td key={c}>{r.input[c]}</Td>
            ))}
            <Td>
              <RunBadge status={r.status} />
              {r.error && <span className="mt-1 block text-sm text-bad">{r.error}</span>}
            </Td>
            <Td className="min-w-72">
              {made && (
                <details>
                  <summary className="text-sm text-link">{made.title}</summary>
                  <div className="prose-answer mt-2 max-h-72 overflow-auto rounded-control bg-sunk p-3 text-sm" dangerouslySetInnerHTML={{ __html: toHtml(made.text) }} />
                </details>
              )}
              {made?.link && (
                <TextLink href={made.link} className="text-sm">
                  Open it
                </TextLink>
              )}
            </Td>
            <Td>{can && r.status === "waiting_approval" && <Decide projectId={projectId} id={r.id} />}</Td>
          </tr>
        );
      })}
    </Table>
  );
}
