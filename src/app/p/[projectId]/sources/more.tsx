import { checkPlaces, lookForMentions } from "@/app/actions/research";
import { EngineLabel, link, RateCell } from "@/components/data";
import { ActionForm, AutoSelect, Submit } from "@/components/form";
import { Badge, ButtonLink, Card, EmptyState, EvidenceTag, More, Stack, Table, Td, TextLink, type Tone } from "@/components/ui";
import { creditCost } from "@/lib/config";
import { ago, plural, shortDate } from "@/lib/format";
import type { Ctx } from "@/services/context";
import { brands, type Filter } from "@/services/measure";
import { placements } from "@/services/products";
import { CHANNELS, rankedThreads, subQueries, webMentions } from "@/services/research";

type Props = { ctx: Ctx; f: Filter; q: Record<string, string>; can: boolean; keep: Record<string, string | null | undefined> };
const STATE: Record<string, [Tone, string]> = { yes: ["good", "Covered"], partly: ["warn", "Partly"], no: ["bad", "No page"], unknown: ["neutral", "Not known"] };

/** P24 */
export async function SubQueries({ ctx, f }: Props) {
  const r = await subQueries(ctx, f);
  const base = `/p/${ctx.projectId}`;
  if (!r.rows.length) return <EmptyState title="No searches recorded in these dates">Some assistants tell us what they searched for before they answered. Others do not.</EmptyState>;
  const gaps = r.rows.filter((x) => x.state === "no").length;
  return (
    <Card
      title="What assistants search for before they answer"
      note="One question can set off several searches. If a page of yours covers a search, you have a better chance of being linked to."
      action={<EvidenceTag kind="Observed" />}
    >
      {!r.pages ? (
        <p className="mb-4">
          <TextLink href={`${base}/site`}>Check your site</TextLink> and we can show which searches your pages cover.
        </p>
      ) : (
        <p className="mb-4">
          {gaps ? `${plural(gaps, "search", "searches")} here ${gaps === 1 ? "has" : "have"} no page of yours behind ${gaps === 1 ? "it" : "them"}.` : "You have a page for every one of these."}
        </p>
      )}
      <Table caption="Searches assistants ran" head={["Search", "Times", "Your page", "You were linked to", "Assistants", ""]}>
        {r.rows.map((x) => (
          <tr key={x.query}>
            <Td className="min-w-56">
              {x.query}
              <More summary={plural(x.prompts.length, "prompt")}>
                <ul className="list-disc pl-5 text-sm">
                  {x.prompts.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </More>
            </Td>
            <Td>{x.times}</Td>
            <Td>
              <Badge tone={STATE[x.state][0]}>{STATE[x.state][1]}</Badge>
              {x.page && (
                <a href={x.page.url} target="_blank" rel="noopener noreferrer" className="mt-1 block max-w-56 truncate text-sm text-link underline">
                  {x.page.title}
                </a>
              )}
            </Td>
            <Td>
              <RateCell r={x.linked} />
            </Td>
            <Td className="whitespace-nowrap">
              <More summary={plural(x.engines.length, "assistant")}>
                {x.engines.map((e) => (
                  <span key={e} className="block text-sm">
                    <EngineLabel id={e} />
                  </span>
                ))}
              </More>
            </Td>
            <Td>
              {x.state === "no" && (
                <ButtonLink small variant="secondary" href={link(`${base}/content/new`, { about: x.query })}>
                  Write one
                </ButtonLink>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      <p className="mt-4 text-sm text-muted">“Covered” means one page of yours uses at least 80% of the search's main words. It is a guide, not a promise.</p>
    </Card>
  );
}
const channelSelect = (value: string, all: Record<string, string>) => (
  <AutoSelect name="channel" label="Where" value={value} options={[{ value: "", label: "Anywhere" }, ...Object.entries(all).map(([v, label]) => ({ value: v, label }))]} />
);
/** P68 */
export async function Forums({ ctx, f, q, keep }: Props) {
  const rows = await rankedThreads(ctx, f, { channel: q.channel, missing: q.show === "missing" });
  return (
    <Card
      title="Forum and video pages Google ranks for your prompts"
      note="AI assistants often lean on these. We read the title and the preview Google shows, never the thread itself."
      action={
        <form method="get" className="flex flex-wrap gap-3">
          {Object.entries(keep).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
          {channelSelect(q.channel ?? "", { reddit: "Reddit", youtube: "YouTube", tiktok: "TikTok", quora: "Quora", forum: "Other forums" })}
          <AutoSelect
            name="show"
            label="Show"
            value={q.show ?? ""}
            options={[
              { value: "", label: "All" },
              { value: "missing", label: "Without your name" },
            ]}
          />
        </form>
      }
    >
      {rows.length ? (
        <Table caption="Ranked forum and video pages" head={["Page", "Where", "Best place", "Prompts", "Names you", "Names competitors", "Used by AI"]}>
          {rows.map((t) => (
            <tr key={t.url}>
              <Td className="min-w-64">
                <a href={t.url} target="_blank" rel="noopener noreferrer nofollow" className="text-link underline">
                  {t.title}
                </a>
                {t.snippet && <span className="line-clamp-2 text-sm text-muted">{t.snippet}</span>}
              </Td>
              <Td>{{ reddit: "Reddit", youtube: "YouTube", tiktok: "TikTok", quora: "Quora" }[t.channel] ?? "Forum"}</Td>
              <Td>{t.rank}</Td>
              <Td>{t.prompts.length}</Td>
              <Td>{t.own ? <Badge tone="good">Yes</Badge> : <Badge>No</Badge>}</Td>
              <Td>{t.rivals.join(", ")}</Td>
              <Td>{t.cited ? <Badge tone="beam">Yes</Badge> : ""}</Td>
            </tr>
          ))}
        </Table>
      ) : (
        <p className="text-muted">None in these dates. They come with the Google AI Overviews check, so keep that assistant switched on.</p>
      )}
      <p className="mt-4 text-sm text-muted">If you join in, say who you are. Most forums ban hidden promotion, and people notice.</p>
    </Card>
  );
}
/** P29 */
export async function Mentions({ ctx, f, q, can, keep }: Props) {
  const [rows, list] = await Promise.all([webMentions(ctx, f, { channel: q.channel, brand: q.brand }), brands(ctx)]);
  const named = list.filter((b) => ["own", "competitor"].includes(b.kind)).map((b) => ({ value: b.id as string, label: b.name as string }));
  return (
    <Stack className="space-y-6">
      <Card
        title="Where you are talked about"
        note="Pages on Reddit, YouTube and TikTok that name you or your two most-named competitors. We look every Monday."
        action={
          <form method="get" className="flex flex-wrap gap-3">
            {Object.entries(keep).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
            <AutoSelect name="brand" label="Brand" value={q.brand ?? ""} options={[{ value: "", label: "All" }, ...named]} />
            {channelSelect(q.channel ?? "", CHANNELS)}
          </form>
        }
      >
        {rows.length ? (
          <Table caption="Mentions" head={["Page", "Where", "Names", "First seen", "Used by AI"]}>
            {rows.map((m) => (
              <tr key={m.id}>
                <Td className="min-w-64">
                  <a href={m.url} target="_blank" rel="noopener noreferrer nofollow" className="text-link underline">
                    {m.title || m.url}
                  </a>
                  {m.snippet && <span className="line-clamp-2 text-sm text-muted">{m.snippet}</span>}
                </Td>
                <Td>{CHANNELS[m.channel as keyof typeof CHANNELS]}</Td>
                <Td>{m.brand_kind === "own" ? <strong>{m.brand}</strong> : m.brand}</Td>
                <Td className="whitespace-nowrap">{shortDate(m.first_seen)}</Td>
                <Td>{m.used_by_ai ? <Badge tone="beam">Yes</Badge> : ""}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-muted">Nothing found in these dates.</p>
        )}
        <p className="mt-4 text-sm text-muted">
          <EvidenceTag kind="Observed" /> This is what a search engine returns for your name. It is a sample, not every mention.
        </p>
      </Card>
      {can && (
        <Card title="Look now" note={`Searches Reddit, YouTube, TikTok and other websites. Uses ${plural(creditCost("web_mentions"), "action credit")}.`}>
          <ActionForm action={lookForMentions.bind(null, ctx.projectId)} className="flex flex-wrap items-end gap-3">
            <label>
              <span className="mb-1 block font-medium">Brand</span>
              <select name="brand" className="field w-56">
                {named.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>
            <Submit pending="Searching…">Search</Submit>
          </ActionForm>
        </Card>
      )}
    </Stack>
  );
}
/** P67 */
export async function Places({ ctx, f, can }: Props) {
  const rows = await placements(ctx, f);
  if (!rows.length) return <EmptyState title="No websites to show yet">We list websites AI links to for your prompts that are not yours or a competitor's.</EmptyState>;
  const checked = rows.some((r) => r.checkedAt);
  return (
    <Card
      title="Places to advertise"
      note="These websites are linked to in answers to your prompts. If they sell space, your advert can sit on the page a buyer opens next."
      action={
        <span className="flex flex-wrap items-start gap-2">
          {can && (
            <ActionForm action={checkPlaces.bind(null, ctx.projectId)}>
              <Submit small variant={checked ? "secondary" : "primary"} pending="Checking…">
                Check who sells adverts
              </Submit>
            </ActionForm>
          )}
          {rows.some((r) => r.google) && (
            <ButtonLink small variant="secondary" prefetch={false} href={link(`/p/${ctx.projectId}/sources/placements`, { from: f.from, to: f.to })}>
              Download list for Google Ads
            </ButtonLink>
          )}
        </span>
      }
    >
      <Table caption="Places to advertise" head={["Website", "Links in answers", "Prompts", "Google Ads can reach it", "Advertise direct", "Checked"]}>
        {rows.map((r) => (
          <tr key={r.domain}>
            <Td className="font-medium">{r.domain}</Td>
            <Td>{r.links}</Td>
            <Td>{r.prompts}</Td>
            <Td>{r.google === null ? "Not checked" : r.google ? <Badge tone="good">Yes</Badge> : <Badge>No</Badge>}</Td>
            <Td>
              {r.contact ? (
                <a href={r.contact} target="_blank" rel="noopener noreferrer nofollow" className="text-link underline">
                  Their advertising page
                </a>
              ) : r.checkedAt ? (
                "None found"
              ) : (
                ""
              )}
            </Td>
            <Td>{r.checkedAt ? ago(r.checkedAt) : ""}</Td>
          </tr>
        ))}
      </Table>
      <p className="mt-4 text-sm text-muted">
        “Google Ads can reach it” means the site's own public ads.txt file lists Google as a seller. Add the list to a Display campaign as website placements. We never create or change adverts for
        you, and an advert does not change what an assistant says.
      </p>
    </Card>
  );
}
