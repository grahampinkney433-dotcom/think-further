import type { Metadata } from "next";
import { bulkPrompts } from "@/app/actions/project";
import { findDemand } from "@/app/actions/research";
import { Filters, link, queryOf, RateCell } from "@/components/data";
import { ActionForm, Submit } from "@/components/form";
import { Badge, ButtonLink, Card, EmptyState, Input, Meter, PageHeader, Stack, Table, Tabs, Td, Term, TextLink } from "@/components/ui";
import { SavedViews } from "@/components/views";
import { creditCost, engineName, location } from "@/lib/config";
import { number, percent, plural } from "@/lib/format";
import { requireProject } from "@/services/auth";
import { facets, filterFrom, promptTable } from "@/services/measure";
import { usage } from "@/services/quota";
import { demandNote } from "@/services/research";
import { SelectAll } from "./select-all";

export const metadata: Metadata = { title: "Prompts" };
const SORTS: Record<string, string> = { priority: "Priority", mention: "Mention rate", text: "A to Z", new: "Newest" };
export default async function Prompts({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const q = await searchParams;
  const f = filterFrom(q);
  const status = ["paused", "archived"].includes(q.status) ? q.status : "active";
  const sort = SORTS[q.sort] ? q.sort : "priority";
  const [rows, fc, u] = await Promise.all([promptTable(ctx, f, { status, search: q.q }), facets(ctx), usage(ctx)]);
  const by = {
    priority: (a: (typeof rows)[0], b: (typeof rows)[0]) => b.opportunity.score - a.opportunity.score,
    mention: (a: (typeof rows)[0], b: (typeof rows)[0]) => (b.metrics?.mentionRate.value ?? -1) - (a.metrics?.mentionRate.value ?? -1),
    text: (a: (typeof rows)[0], b: (typeof rows)[0]) => a.text.localeCompare(b.text),
    new: (a: (typeof rows)[0], b: (typeof rows)[0]) => +b.created_at - +a.created_at,
  }[sort as "priority"];
  rows.sort(by);
  const base = `/p/${projectId}`,
    here = `${base}/prompts`;
  const edit = ["owner", "admin", "editor"].includes(ctx.role);
  const page = Math.max(1, Number(q.page) || 1),
    size = 100;
  const shown = rows.slice((page - 1) * size, page * size);
  return (
    <>
      <PageHeader title="Prompts" intro="The questions we ask AI assistants for you.">
        {edit && (
          <>
            <ButtonLink variant="secondary" href={`${here}/ideas`}>
              Find ideas
            </ButtonLink>
            <ButtonLink variant="secondary" href={`${here}/research`}>
              Research a topic
            </ButtonLink>
            <ButtonLink variant="secondary" href={`${here}/personas`}>
              Personas
            </ButtonLink>
            <ButtonLink href={`${here}/add`}>Add prompts</ButtonLink>
          </>
        )}
      </PageHeader>
      <Tabs
        label="Prompt status"
        current={status}
        items={[
          ["active", "Tracked"],
          ["paused", "Paused"],
          ["archived", "Archived"],
        ].map(([key, label]) => ({ key, label, href: link(here, queryOf(f), { status: key }) }))}
      />
      <Filters
        filter={f}
        engines={ctx.project.engines}
        facets={fc}
        keep={{ status: q.status, sort: q.sort }}
        extra={<input name="q" type="search" defaultValue={q.q} placeholder="Search prompts" aria-label="Search prompts" className="field w-44 py-1" />}
      />
      <SavedViews ctx={ctx} page="prompts" query={q} />
      <Stack>
        <div className="flex flex-wrap items-center gap-4 text-sm text-muted">
          <span className="w-40">
            <Meter value={u.promptsUsed} max={u.promptsLimit} label="Prompts used" />
          </span>
          <span>
            {number(u.promptsUsed)} of {plural(u.promptsLimit, "prompt")} in your plan
          </span>
          {edit && status === "active" && (
            <ActionForm action={findDemand.bind(null, projectId)}>
              <Submit small variant="quiet" pending="Looking…">
                Estimate how often these are asked ({creditCost("demand_lookup")} credits)
              </Submit>
            </ActionForm>
          )}
          <span className="ml-auto flex flex-wrap gap-2">
            Sort:{" "}
            {Object.entries(SORTS).map(([k, l]) =>
              k === sort ? (
                <strong key={k} className="text-text">
                  {l}
                </strong>
              ) : (
                <TextLink key={k} href={link(here, queryOf(f), { status: q.status, sort: k })}>
                  {l}
                </TextLink>
              ),
            )}
          </span>
        </div>
        {rows.length ? (
          <ActionForm action={bulkPrompts.bind(null, projectId)}>
            <Card>
              {edit && (
                <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-line pb-3">
                  <SelectAll />
                  <select name="do" aria-label="What to do with the ticked prompts" className="field w-auto py-1">
                    {(status === "active"
                      ? [
                          ["recheck", "Check now (uses credits)"],
                          ["pause", "Pause"],
                        ]
                      : [["resume", "Track again"]]
                    )
                      .concat([
                        ["archive", "Archive"],
                        ["topic", "Set topic to"],
                        ["category", "Set category to"],
                        ["tag", "Add tags"],
                        ["untag", "Remove tags"],
                        ["value", "Set value to (0 to 100)"],
                        ["daily", "Check daily"],
                        ["weekly", "Check weekly"],
                        ["branded", "Mark as with your name"],
                        ["unbranded", "Mark as without your name"],
                      ])
                      .map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                  </select>
                  <Input name="value" aria-label="Topic, tag or value" placeholder="Topic, tag or value" className="w-44 py-1" />
                  <Submit small variant="secondary">
                    Apply
                  </Submit>
                </div>
              )}
              <Table
                caption="Prompts"
                head={[
                  edit ? (
                    <span key="t" className="sr-only">
                      Tick
                    </span>
                  ) : (
                    ""
                  ),
                  "Prompt",
                  <Term key="m" k="mention_rate">
                    Mention rate
                  </Term>,
                  "Citation rate",
                  "Strongest competitor",
                  "Asked each month",
                  <Term key="o" k="opportunity_score">
                    Priority
                  </Term>,
                ]}
              >
                {shown.map((p) => (
                  <tr key={p.id}>
                    <Td>{edit && <input type="checkbox" name="ids" value={p.id} aria-label={`Tick ${p.text}`} className="mt-1 size-4 accent-action" />}</Td>
                    <Td className="min-w-64">
                      <TextLink href={`${here}/${p.id}`}>{p.text}</TextLink>
                      <span className="mt-1 flex flex-wrap gap-1">
                        {p.topic && <Badge>{p.topic}</Badge>}
                        {p.branded && <Badge tone="beam">Your name</Badge>}
                        {p.tags.map((t: string) => (
                          <Badge key={t}>#{t}</Badge>
                        ))}
                        {(p.city || p.country !== ctx.project.country) && <Badge>{p.city ? p.city.split(",")[0] : location(p.country).name}</Badge>}
                        {p.persona_name && <Badge>{p.persona_name}</Badge>}
                        {p.frequency === "weekly" && <Badge>Weekly</Badge>}
                        {p.engines && <Badge>{p.engines.map(engineName).join(", ")}</Badge>}
                      </span>
                    </Td>
                    <Td>
                      <RateCell r={p.metrics?.mentionRate} bold />
                    </Td>
                    <Td>{percent(p.metrics?.citationRate.value)}</Td>
                    <Td>{p.leader ? `${p.leader.name} ${percent(p.leader.rate)}` : "None named"}</Td>
                    <Td>
                      {p.demand === null ? (
                        <span className="text-muted">Not known</span>
                      ) : (
                        <span title={demandNote(p.demand_source)}>
                          {number(p.demand)}
                          <span className="block text-sm text-muted">{p.demand_source === "manual" ? "Your figure" : "Estimate"}</span>
                        </span>
                      )}
                    </Td>
                    <Td>
                      <span className="font-semibold">{p.opportunity.score}</span>
                      {p.opportunity.assumed.length > 0 && (
                        <span className="block text-sm text-muted" title="We used a middle value where data is missing">
                          assumed {p.opportunity.assumed.join(" and ")}
                        </span>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
              {rows.length > size && (
                <p className="mt-3 flex gap-3">
                  {page > 1 && <TextLink href={link(here, q, { page: String(page - 1) })}>Previous</TextLink>}
                  <span>
                    Page {page} of {Math.ceil(rows.length / size)}
                  </span>
                  {page * size < rows.length && <TextLink href={link(here, q, { page: String(page + 1) })}>Next</TextLink>}
                </p>
              )}
            </Card>
          </ActionForm>
        ) : (
          <EmptyState title={status === "active" ? "No prompts match" : `Nothing ${status}`} action={edit && status === "active" && <ButtonLink href={`${here}/add`}>Add prompts</ButtonLink>} />
        )}
      </Stack>
    </>
  );
}
