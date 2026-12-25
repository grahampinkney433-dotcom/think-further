import { attribute } from "@/app/actions/act";
import { link } from "@/components/data";
import { ActionForm, Submit } from "@/components/form";
import { Badge, Card, EmptyState, EvidenceTag, Field, Grid, Input, More, Stack, Table, Td, Term, TextLink } from "@/components/ui";
import { percent, plural } from "@/lib/format";
import { accuracyRate } from "@/lib/metrics";
import { claimCounts, type Impression, perception } from "@/services/accuracy";
import type { Ctx } from "@/services/context";
import type { Filter } from "@/services/measure";

function List({ rows, base, caption }: { rows: Impression[]; base: string; caption: string }) {
  return (
    <Table caption={caption} head={["What it says", "In how many answers", "Before", "Feeling", "In its own words"]}>
      {rows.slice(0, 25).map((r) => (
        <tr key={r.label}>
          <Td className="font-medium">
            {r.label} {r.custom && <Badge tone="beam">Yours</Badge>}
            <span className="block text-sm font-normal text-muted">{r.engines.join(", ")}</span>
          </Td>
          <Td>
            {percent(r.share)} <span className="block text-sm text-muted">{plural(r.n, "answer")}</span>
          </Td>
          <Td className="text-muted">{r.before ? percent(r.before) : "New"}</Td>
          <Td>
            <Badge tone={r.polarity > 0.15 ? "good" : r.polarity < -0.15 ? "bad" : "neutral"}>{r.polarity > 0.15 ? "Good" : r.polarity < -0.15 ? "Bad" : "Neutral"}</Badge>
          </Td>
          <Td className="min-w-64">
            “{r.quote}”{" "}
            <TextLink href={`${base}/answers/${r.answer}`} className="whitespace-nowrap text-sm">
              See the answer
            </TextLink>
          </Td>
        </tr>
      ))}
    </Table>
  );
}
export async function Perception({ ctx, f }: { ctx: Ctx; f: Filter }) {
  const [p, c] = await Promise.all([perception(ctx, f), claimCounts(ctx, f)]);
  const base = `/p/${ctx.projectId}`;
  const right = accuracyRate(c.match, c.match + c.wrong);
  const can = ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only";
  return (
    <Stack className="space-y-6">
      <Grid>
        <Card title={<Term k="accuracy_rate">Accuracy rate</Term>} action={<EvidenceTag kind="Observed" />}>
          <p className="font-display text-3xl font-semibold">{right.value === null ? "Nothing to check yet" : percent(right.value)}</p>
          <p className="mt-1 text-sm text-muted">
            {c.match} correct, {c.wrong} wrong, {c.unverifiable} not covered by your facts{c.unchecked ? `, ${c.unchecked} waiting to be checked` : ""}.
          </p>
          <p className="mt-3 flex flex-wrap gap-4 text-sm">
            {c.wrong > 0 && <TextLink href={link(`${base}/actions`, { view: "wrong" })}>See the wrong claims</TextLink>}
            <TextLink href={`${base}/settings/facts`}>Your facts</TextLink>
          </p>
        </Card>
        <Card title="Words you want to be known for" note="Name a quality and other ways of saying it. We group them and count them together.">
          <Stack>
            {p.custom.length > 0 && (
              <ActionForm action={attribute.bind(null, ctx.projectId)}>
                <ul className="flex flex-wrap gap-2">
                  {p.custom.map((x) => {
                    const hit = p.attributes.find((a) => a.label === x.label);
                    return (
                      <li key={x.id} className="flex items-center gap-1 rounded-full border border-line py-0.5 pl-3 pr-1 text-sm">
                        {x.label}: {hit ? percent(hit.share) : "not said"}
                        {can && (
                          <button type="submit" name="delete" value={x.id} className="size-6 rounded-full hover:bg-sunk" aria-label={`Remove ${x.label}`}>
                            ×
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </ActionForm>
            )}
            {can && (
              <More summary="Add a quality">
                <ActionForm action={attribute.bind(null, ctx.projectId)} resetOnOk className="space-y-3">
                  <Field label="Quality" name="label">
                    <Input name="label" required maxLength={80} placeholder="fresh" />
                  </Field>
                  <Field label="Other ways of saying it" name="synonyms" hint="Separated by commas.">
                    <Input name="synonyms" placeholder="fresh beans, freshly roasted" />
                  </Field>
                  <Submit small>Add</Submit>
                </ActionForm>
              </More>
            )}
          </Stack>
        </Card>
      </Grid>
      {!p.attributes.length && !p.objections.length ? (
        <EmptyState title="Nothing to show for these dates">Assistants have to describe you, not only name you, before anything appears here.</EmptyState>
      ) : (
        <>
          <Card title="What AI links with you" note={`From ${plural(p.judged, "answer")} that name you. The share is out of those.`}>
            {p.attributes.length ? <List rows={p.attributes} base={base} caption="Qualities AI links with your brand" /> : <p className="text-muted">No qualities found.</p>}
          </Card>
          <Card title="What puts people off" note="Drawbacks AI raises about you. If one is untrue, answer it on your site. If it is true, fix it first.">
            {p.objections.length ? <List rows={p.objections} base={base} caption="Drawbacks AI raises about your brand" /> : <p className="text-muted">AI raised no drawbacks in these answers.</p>}
          </Card>
        </>
      )}
    </Stack>
  );
}
