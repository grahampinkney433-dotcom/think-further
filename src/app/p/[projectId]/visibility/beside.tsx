import { setBenchmark } from "@/app/actions/research";
import { BarList, LineChart } from "@/components/chart";
import { ActionForm, AutoSelect, Submit } from "@/components/form";
import { Badge, Card, EmptyState, EvidenceTag, Field, Grid, Notice, Select, Stack, Stat, Table, Td, TextLink } from "@/components/ui";
import { engineName, location, sectorName, sectors } from "@/lib/config";
import { comingSoon } from "@/lib/features";
import { date, number, percent, plural } from "@/lib/format";
import { benchmark, MIN_WORKSPACES } from "@/services/benchmarks";
import type { Ctx } from "@/services/context";
import type { filterFrom } from "@/services/measure";
import { besideSearch } from "@/services/research";

/** P30: three lines on one time line. They are never added together or put on one axis. */
export async function BesideSearch({ ctx, f }: { ctx: Ctx; f: ReturnType<typeof filterFrom> }) {
  const r = await besideSearch(ctx, f);
  const line = (name: string, pick: (w: (typeof r.weeks)[number]) => number | null, own = true) => ({ name, own, points: r.weeks.map((w) => ({ day: w.week, value: pick(w) })) });
  const base = `/p/${ctx.projectId}`;
  return (
    <Stack className="space-y-6">
      <form method="get">
        <input type="hidden" name="view" value="search" />
        <AutoSelect
          name="range"
          label="Dates"
          value={f.range}
          options={[
            { value: "28", label: "Last 28 days" },
            { value: "90", label: "Last 90 days" },
            { value: "365", label: "Last 12 months" },
          ]}
        />
      </form>
      <p className="max-w-2xl text-muted">
        When AI names you more, people often search for your name next. These charts share the same weeks so you can see whether they move together. That alone does not prove one caused the other.
      </p>
      <Card title="How often AI names you" action={<EvidenceTag kind="Observed" />}>
        <LineChart title="Mention rate each week" series={[line("Mention rate", (w) => w.mentionRate)]} height={200} />
      </Card>
      {r.hasSearch ? (
        <Card title="Searches on Google" note="How often your site was shown in results, from Search Console." action={<EvidenceTag kind="Observed" />}>
          <LineChart title="Google impressions each week" format="number" series={[line("Searches with your name", (w) => w.branded), line("Other searches", (w) => w.other, false)]} height={200} />
        </Card>
      ) : (
        <EmptyState title="Add your Google searches" action={comingSoon("gsc") ? <Badge>Coming soon</Badge> : <TextLink href={`${base}/settings/integrations`}>Connect Search Console</TextLink>}>
          Then you can see searches for your name beside your AI results.
        </EmptyState>
      )}
      <Card title="New pages that mention you" note="On Reddit, YouTube, TikTok and other websites, in the week we first saw them." action={<EvidenceTag kind="Observed" />}>
        <LineChart title="New mentions each week" format="number" series={[line("New pages", (w) => w.mentions)]} height={200} />
        <p className="mt-2 text-sm">
          <TextLink href={`${base}/sources?view=mentions`}>See the pages</TextLink>
        </p>
      </Card>
      {r.topQueries.length > 0 && (
        <Card title="Your biggest Google searches">
          <Table caption="Top Google searches" head={["Search", "Times shown", "Clicks", ""]}>
            {r.topQueries.map((q) => (
              <tr key={q.query}>
                <Td>{q.query}</Td>
                <Td>{number(q.impressions)}</Td>
                <Td>{number(q.clicks)}</Td>
                <Td>{q.branded && <Badge tone="beam">Your name</Badge>}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </Stack>
  );
}
const BAND = { top: "In the top quarter", upper: "Above the middle", lower: "Below the middle", bottom: "In the bottom quarter" } as const;
/** P19 */
export async function Industry({ ctx }: { ctx: Ctx }) {
  const b = await benchmark(ctx);
  const can = ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only";
  const form = (joined: boolean) => (
    <ActionForm action={setBenchmark.bind(null, ctx.projectId)} className="flex flex-wrap items-end gap-3">
      <Field label="Your industry" name="sector">
        <Select name="sector" defaultValue={b.sector ?? ""} options={[{ value: "", label: "Choose one" }, ...sectors.map((s) => ({ value: s.id, label: s.name }))]} />
      </Field>
      <Submit name="do" value="join" variant={joined ? "secondary" : "primary"}>
        {joined ? "Change industry" : "Join"}
      </Submit>
      {joined && (
        <Submit name="do" value="leave" variant="quiet">
          Leave
        </Submit>
      )}
    </ActionForm>
  );
  const industry = sectorName(b.sector) ?? "Example industry";
  const place = location(ctx.project.country).name;
  if (!b.joined)
    return (
      <Card title="Compare yourself with your industry">
        <Stack>
          <p className="max-w-2xl">See which brands AI names most in your industry, and where you stand. It is for people who share: to see the comparison, you add your answers to it.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>We use only what AI assistants said in answer to questions without a brand name in them.</li>
            <li>We never share your questions, your competitor list, your sales or your name as a member.</li>
            <li>A comparison appears only when at least {MIN_WORKSPACES} workspaces have joined, and no one of them can supply more than 30% of it.</li>
            <li>You can leave at any time.</li>
          </ul>
          {can ? form(false) : <Notice>Someone who can edit this project can join.</Notice>}
        </Stack>
      </Card>
    );
  return (
    <Stack className="space-y-6">
      {b.board ? (
        <>
          <Grid cols={3}>
            <Stat
              hero
              label="Where you stand"
              value={b.band ? BAND[b.band] : "Not enough data"}
              evidence="Observed"
              detail={`Your mention rate is ${percent(b.you)} over 28 days, for questions without your name`}
            />
            <Stat
              label="Middle of your industry"
              value={percent(b.board.quartiles.p50)}
              evidence="Observed"
              detail={`Half fall between ${percent(b.board.quartiles.p25)} and ${percent(b.board.quartiles.p75)}, to the nearest 5%`}
            />
            <Stat label="Based on" value={number(b.board.answers)} detail={`answers from ${plural(b.board.workspaces, "workspace")}. Worked out on ${date(b.board.day)}.`} />
          </Grid>
          <Card
            title={`Brands AI names most: ${industry}, ${place}`}
            note="How many of the pooled answers name each brand. Members track different questions, so read this as a picture and not a league table."
            action={<EvidenceTag kind="Observed" />}
          >
            <BarList
              title="Brands named most"
              rows={b.board.brands.map((x) => ({ label: x.name, value: x.rate, low: x.low, high: x.high, own: x.domain === ctx.project.domain, detail: `${number(x.mentions)} answers` }))}
            />
            <p className="mt-4 text-sm text-muted">Answers from {b.board.engines.map((e) => `${engineName(e.engine)} (${number(e.answers)})`).join(", ")}.</p>
          </Card>
        </>
      ) : (
        <Notice title={`You have joined ${industry} in ${place}`}>
          There are not enough members yet for a fair and private comparison. We work it out every Monday, and it will appear here once there are.
        </Notice>
      )}
      {can && <Card title="Your membership">{form(true)}</Card>}
    </Stack>
  );
}
