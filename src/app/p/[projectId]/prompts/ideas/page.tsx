import type { Metadata } from "next";
import { decideIdeas, findPrompts } from "@/app/actions/project";
import { ActionForm, Submit } from "@/components/form";
import { Badge, Card, EmptyState, Field, PageHeader, Select, Stack, Table, Td, Textarea, TextLink } from "@/components/ui";
import { creditCost } from "@/lib/config";
import { comingSoon } from "@/lib/features";
import { number, plural } from "@/lib/format";
import { requireProject } from "@/services/auth";
import { suggestions } from "@/services/prompts";
import { SelectAll } from "../select-all";

export const metadata: Metadata = { title: "Prompt ideas" };
export default async function Ideas({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const rows = await suggestions(ctx);
  return (
    <>
      <PageHeader title="Prompt ideas" intro="Questions worth tracking. Nothing is tracked until you accept it." />
      <Stack>
        <Card title="Find ideas" note={`Uses ${plural(creditCost("prompt_ideas"), "action credit")} each time.`}>
          <ActionForm action={findPrompts.bind(null, projectId)} className="space-y-4">
            <Field label="Look in" name="source">
              <Select
                name="source"
                options={[
                  { value: "website", label: "A page on your website" },
                  { value: "keywords", label: "Keywords I paste below" },
                  ...(comingSoon("gsc") ? [] : [{ value: "search_console", label: "Your Search Console queries" }]),
                  { value: "competitors", label: "Your competitors" },
                ]}
              />
            </Field>
            <Field label="Page address or keywords" name="input" hint="Only needed for the first two. Leave blank to use your home page.">
              <Textarea name="input" rows={3} />
            </Field>
            <Submit pending="Looking…">Find ideas</Submit>
          </ActionForm>
        </Card>
        {rows.length ? (
          <ActionForm action={decideIdeas.bind(null, projectId)}>
            <Card title={plural(rows.length, "idea")}>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <SelectAll />
                <Submit small name="do" value="accept">
                  Track ticked
                </Submit>
                <Submit small variant="secondary" name="do" value="dismiss">
                  Remove ticked
                </Submit>
              </div>
              <Table caption="Prompt ideas" head={["", "Prompt", "Topic", "From", "Demand"]}>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <Td>
                      <input type="checkbox" name="ids" value={r.id} aria-label={`Tick ${r.text}`} className="mt-1 size-4 accent-action" />
                    </Td>
                    <Td>{r.text}</Td>
                    <Td>{r.topic && <Badge>{r.topic}</Badge>}</Td>
                    <Td>{r.origin.replace("_", " ")}</Td>
                    <Td>{r.demand === null ? "Not known" : `${number(r.demand)} a month`}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
          </ActionForm>
        ) : (
          <EmptyState title="No ideas waiting">Choose where to look above.</EmptyState>
        )}
        <p>
          <TextLink href={`/p/${projectId}/prompts`}>Back to prompts</TextLink>
        </p>
      </Stack>
    </>
  );
}
