"use client";
import { useActionState } from "react";
import { lookUp, trackFound } from "@/app/actions/research";
import { BarList } from "@/components/chart";
import { ActionForm, Submit } from "@/components/form";
import { Badge, Card, EvidenceTag, Field, Grid, Input, More, Notice, Select, Stack, Table, Td } from "@/components/ui";

type Choice = { value: string; label: string };
type Found = {
  find: string;
  fetchedAt: string;
  bought: boolean;
  total: number;
  tracked: string[];
  brands: { name: string; questions: number }[];
  sites: { domain: string; questions: number }[];
  questions: { question: string; volume: number | null; brands: string[]; searches: string[]; sources: { domain: string; url: string; title: string }[] }[];
};
export function ResearchForm({
  projectId,
  find,
  country,
  can,
  credits,
  engines,
  countries,
}: {
  projectId: string;
  find: string;
  country: string;
  can: boolean;
  credits: number;
  engines: Choice[];
  countries: Choice[];
}) {
  const [state, run] = useActionState(lookUp.bind(null, projectId), null);
  const r = state?.data as Found | undefined;
  return (
    <>
      <Card title="What do you want to look up?" note={`Uses ${credits} action credits. The same search is free for a week after someone has run it.`}>
        <form action={run} className="space-y-4">
          <Grid cols={3}>
            <Field label="Brand, website or topic" name="find">
              <Input name="find" required defaultValue={find} placeholder="coffee subscription" maxLength={120} />
            </Field>
            <Field label="Assistant" name="engine">
              <Select name="engine" options={engines} />
            </Field>
            <Field label="Country" name="country">
              <Select name="country" defaultValue={country} options={countries} />
            </Field>
          </Grid>
          <Submit pending="Searching…">Look it up</Submit>
        </form>
        <div aria-live="polite" className="mt-3">
          {state?.error && <Notice tone="bad">{state.error}</Notice>}
          {r && !r.questions.length && <Notice>We found no questions for “{r.find}”. Try a shorter or more common phrase.</Notice>}
        </div>
      </Card>
      {r && r.questions.length > 0 && (
        <Stack>
          <Notice tone="good" title={`${r.total.toLocaleString("en-GB")} questions found for “${r.find}”`}>
            Showing the {r.questions.length} asked most. {r.bought ? "" : "This search was free, because it was run in the last week."}
          </Notice>
          <Grid>
            <Card title="Brands named most">
              {r.brands.length ? (
                <BarList title="Brands named most" format="number" rows={r.brands.map((b) => ({ label: b.name, value: b.questions }))} />
              ) : (
                <p className="text-muted">No brands were named.</p>
              )}
            </Card>
            <Card title="Websites linked to most">
              {r.sites.length ? (
                <BarList title="Websites linked to most" format="number" rows={r.sites.map((s) => ({ label: s.domain, value: s.questions }))} />
              ) : (
                <p className="text-muted">No websites were linked to.</p>
              )}
            </Card>
          </Grid>
          <Card title="The questions" note="Tick any you want to track." action={<EvidenceTag kind="Estimated" />}>
            <ActionForm action={trackFound.bind(null, projectId)}>
              <Table caption="Questions found" head={["", "Question", "Asked each month", "Brands named"]}>
                {r.questions.map((q) => (
                  <tr key={q.question}>
                    <Td>
                      {can && !r.tracked.includes(q.question.toLowerCase()) && (
                        <input type="checkbox" name="ask" value={q.question} aria-label={`Tick ${q.question}`} className="mt-1 size-4 accent-action" />
                      )}
                    </Td>
                    <Td className="min-w-64">
                      {q.question} {r.tracked.includes(q.question.toLowerCase()) && <Badge>Tracked</Badge>}
                      {q.sources.length > 0 && (
                        <More summary={`Pages linked to (${q.sources.length})`}>
                          <ul className="space-y-1 text-sm">
                            {q.sources.slice(0, 10).map((s) => (
                              <li key={s.url}>
                                <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-link underline">
                                  {s.title || s.domain}
                                </a>
                              </li>
                            ))}
                          </ul>
                        </More>
                      )}
                    </Td>
                    <Td>{q.volume === null ? "Not known" : q.volume.toLocaleString("en-GB")}</Td>
                    <Td>{q.brands.slice(0, 6).join(", ")}</Td>
                  </tr>
                ))}
              </Table>
              {can && (
                <Submit small className="mt-3">
                  Track ticked
                </Submit>
              )}
            </ActionForm>
            <p className="mt-4 text-sm text-muted">These come from a licensed database of AI answers, not from your own checks. Monthly figures are estimates.</p>
          </Card>
        </Stack>
      )}
    </>
  );
}
