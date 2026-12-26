import type { Metadata } from "next";
import { checkShop } from "@/app/actions/research";
import { BarList } from "@/components/chart";
import { EngineLabel, Filters, link, queryOf, RateCell } from "@/components/data";
import { ActionForm, Submit } from "@/components/form";
import { Badge, Card, EmptyState, EvidenceTag, Field, Grid, Input, More, Notice, PageHeader, Stack, Stat, Table, Tabs, Td, TextLink, type Tone } from "@/components/ui";
import { ago, money, number, percent, plural, shortDate } from "@/lib/format";
import { requireProject } from "@/services/auth";
import type { Ctx } from "@/services/context";
import { filterFrom } from "@/services/measure";
import { type AgentCheck, adLibrary, feedGaps, lastShoppingAudit, shelf, wrongPrices } from "@/services/products";

export const metadata: Metadata = { title: "Products" };
export const maxDuration = 120;
const VIEWS = [
  ["", "Shopping answers"],
  ["feed", "Product feed"],
  ["wrong", "Wrong prices"],
  ["agents", "Can an agent buy?"],
  ["ads", "Ads in answers"],
] as const;
type F = ReturnType<typeof filterFrom>;
type Props = { ctx: Ctx; can: boolean; base: string; q: Record<string, string>; f: F };
export default async function Products({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const [{ ctx }, q] = await Promise.all([requireProject(projectId), searchParams]);
  const view = VIEWS.some(([k]) => k === q.view) ? q.view : "";
  const f = filterFrom(q);
  const p: Props = { ctx, q, f, base: `/p/${projectId}`, can: ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only" };
  return (
    <>
      <PageHeader title="Products" intro="When people ask AI what to buy, do your products come up, at the right price?" />
      <Tabs label="Product views" current={view} items={VIEWS.map(([key, label]) => ({ key, label, href: link(`${p.base}/products`, queryOf(f), { view: key }) }))} />
      {["", "wrong", "ads"].includes(view) && (
        <Filters filter={{ ...f, topic: undefined, tag: undefined, country: undefined, branded: undefined }} engines={ctx.project.engines} keep={{ view, q: q.q }} />
      )}
      {view === "feed" ? <Feed {...p} /> : view === "wrong" ? <Wrong {...p} /> : view === "agents" ? <Agents {...p} /> : view === "ads" ? <Ads {...p} /> : <Shelf {...p} />}
    </>
  );
}
const cost = (v: number | null, c: string | null) => (v === null ? "Not shown" : c ? money(v, c) : number(v));
const NoProducts = ({ base }: { base: string }) => (
  <EmptyState title="Add your products first" action={<TextLink href={`${base}/settings/integrations`}>Connect a shop, a Google product feed or upload a file</TextLink>}>
    We need your product list to match it with what AI assistants show.
  </EmptyState>
);

async function Shelf({ ctx, base, f }: Props) {
  const s = await shelf(ctx, f);
  if (!s.products) return <NoProducts base={base} />;
  if (!s.answers)
    return (
      <EmptyState title="No shopping answers in these dates">
        Assistants show products for some questions and not for others. Try tracking questions that end in a purchase, such as “best … under £50”.
      </EmptyState>
    );
  const seen = s.yours.filter((p) => p.shown.k);
  const own = s.merchants.filter((m) => m.own).reduce((n, m) => n + m.times, 0),
    all = s.merchants.reduce((n, m) => n + m.times, 0);
  return (
    <Stack className="space-y-6">
      <Grid cols={3}>
        <Stat hero label="Your products shown" value={`${seen.length} of ${number(s.products)}`} evidence="Observed" detail={`In ${plural(s.answers, "answer")} that showed products`} />
        <Stat
          label="Best place"
          value={seen.length ? `Number ${number(Math.min(...seen.map((p) => p.position ?? 99)))}` : "None"}
          evidence="Observed"
          detail="Average place in the list, for your best product"
        />
        <Stat label="Listings from your shop" value={all ? percent(own / all) : "No data"} evidence="Observed" detail="Of listings where the shop was named. The rest go to other shops." />
      </Grid>
      <Card title="Your products" note="Every time an assistant showed one of your products, matched by barcode, web address or name.">
        <Table caption="Your products in shopping answers" head={["Product", "Shown", "Average place", "Price shown", "Your price", "Shop named", "Assistants"]}>
          {s.yours.slice(0, 60).map((p) => (
            <tr key={p.id}>
              <Td className="min-w-48">
                {p.title}
                <span className="block text-sm text-muted">{p.sku}</span>
              </Td>
              <Td>{p.shown.k ? <RateCell r={p.shown} bold /> : <Badge>Not shown</Badge>}</Td>
              <Td>{p.position === null ? "" : number(p.position)}</Td>
              <Td>{!p.shown.k ? "" : p.low === null ? "None given" : p.low === p.high ? cost(p.low, p.shownCurrency) : `${cost(p.low, p.shownCurrency)} to ${cost(p.high, p.shownCurrency)}`}</Td>
              <Td>{cost(p.price, p.currency)}</Td>
              <Td>{p.merchants.join(", ")}</Td>
              <Td>
                {p.engines.map((e) => (
                  <span key={e} className="mr-2 inline-block">
                    <EngineLabel id={e} />
                  </span>
                ))}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Grid>
        <Card title="Other products shown" note="What people are offered instead.">
          <Table caption="Other products" head={["Product", "Answers", "Price", "Shop"]}>
            {s.others.map((o) => (
              <tr key={o.title}>
                <Td>{o.title}</Td>
                <Td>{o.times}</Td>
                <Td>{cost(o.price, o.currency)}</Td>
                <Td>{o.merchant}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Stack>
          <Card title="Shops named" note="Where AI sends the buyer.">
            <BarList title="Shops named" format="number" rows={s.merchants.map((m) => ({ label: m.name, value: m.times, own: m.own }))} />
          </Card>
          {s.searches.length > 0 && (
            <Card title="Shopping searches behind these answers" note="What the assistant searched for to find products.">
              <Table caption="Shopping searches" head={["Search", "Answers", "With yours"]}>
                {s.searches.map((x) => (
                  <tr key={x.query}>
                    <Td>{x.query}</Td>
                    <Td>{x.times}</Td>
                    <Td>{x.own}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </Stack>
      </Grid>
    </Stack>
  );
}
const TONE: Record<string, Tone> = { high: "bad", medium: "warn", low: "neutral" };
const WORD: Record<string, string> = { high: "Serious", medium: "Moderate", low: "Minor" };
async function Feed({ ctx, base }: Props) {
  const g = await feedGaps(ctx);
  if (!g.total) return <NoProducts base={base} />;
  return (
    <Stack className="space-y-6">
      <Grid cols={3}>
        <Stat
          hero
          label="Ready for AI shopping"
          value={percent(g.ready / g.total)}
          evidence="Observed"
          detail={`${number(g.ready)} of ${plural(g.total, "product")} have a price, stock status, page and a barcode that is not wrong`}
        />
        <Stat label="Kinds of gap" value={g.gaps.length} evidence="Observed" detail={g.updated ? `Product list last updated ${ago(g.updated)}` : ""} />
        <Stat label="Came from" value={g.sources.length} detail={g.sources.map((s) => s.replace(/_/g, " ")).join(", ")} />
      </Grid>
      {g.gaps.length ? (
        <Card title="What is missing" note="The most serious first. Fix these in your shop, then sync again.">
          <ul className="divide-y divide-line">
            {g.gaps.map((x) => (
              <li key={x.id} className="grid gap-2 py-4 first:pt-0 sm:grid-cols-[1fr_auto]">
                <div>
                  <h3 className="font-semibold">
                    {x.label} <Badge tone={TONE[x.severity]}>{WORD[x.severity]}</Badge>
                  </h3>
                  <p className="text-muted">{x.why}</p>
                  <p className="mt-1">{x.fix}</p>
                  <p className="mt-1 text-sm text-muted">For example: {x.examples.join(", ")}</p>
                </div>
                <p className="font-semibold">
                  {plural(x.products, "product")} <span className="block text-sm font-normal text-muted">{percent(x.products / g.total)}</span>
                </p>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Notice tone="good" title="Nothing missing">
          Every product has what shopping assistants look for.
        </Notice>
      )}
      <p className="text-sm text-muted">
        Shop connections leave out some fields, such as delivery. If you use Google Merchant Center, <TextLink href={`${base}/settings/integrations`}>add its product feed</TextLink> for a fuller
        check.
      </p>
    </Stack>
  );
}
async function Wrong({ ctx, base, f }: Props) {
  const [rows, g] = await Promise.all([wrongPrices(ctx, f), feedGaps(ctx)]);
  if (!g.total) return <NoProducts base={base} />;
  if (!rows.length) return <EmptyState title="No wrong prices found">Every price shown for your shop in these dates matched your product list, to within 1%.</EmptyState>;
  return (
    <Card
      title={`${plural(rows.length, "mismatch", "mismatches")} to look at`}
      note="Only listings for your own shop count. We compare them with your product list as it is now, so a price you changed lately can show up here for a few days."
    >
      <Table caption="Wrong prices" head={["Product", "AI showed", "Your shop says", "Assistant", "Times", "Last seen", ""]}>
        {rows.map((r) => (
          <tr key={`${r.sku}${r.kind}${r.shown}${r.engine}`}>
            <Td className="min-w-48">
              {r.title}
              <span className="block text-sm text-muted">{r.sku}</span>
            </Td>
            <Td>
              <Badge tone="bad">{r.kind === "price" ? cost(Number(r.shown), r.currency) : r.shown}</Badge>
            </Td>
            <Td>{r.kind === "price" ? cost(Number(r.yours), r.currency) : r.yours}</Td>
            <Td>
              <EngineLabel id={r.engine} />
            </Td>
            <Td>{r.times}</Td>
            <Td className="whitespace-nowrap">{shortDate(r.last)}</Td>
            <Td>
              <TextLink href={`${base}/answers/${r.answerId}`}>See it</TextLink>
            </Td>
          </tr>
        ))}
      </Table>
      <p className="mt-4 text-sm text-muted">
        The usual cause is a page whose product data is out of step with the price people see. <TextLink href={`${base}/products?view=agents`}>Check a product page</TextLink>.
      </p>
    </Card>
  );
}
const RESULT: Record<AgentCheck["result"], [Tone, string]> = { pass: ["good", "Good"], warn: ["warn", "Could be better"], fail: ["bad", "Problem"], manual: ["neutral", "Check yourself"] };
async function Agents({ ctx, can }: Props) {
  const a = await lastShoppingAudit(ctx);
  const checks = ((a?.summary?.checks ?? []) as AgentCheck[]).slice().sort((x, y) => ["fail", "warn", "manual", "pass"].indexOf(x.result) - ["fail", "warn", "manual", "pass"].indexOf(y.result));
  return (
    <Stack className="space-y-6">
      <Card
        title="Can an AI shopping agent buy from you?"
        note="Some assistants now shop for people: they open the page, choose a size and go to the basket. We follow the same steps, and stop at the basket. We never buy or sign in."
      >
        {can && (
          <ActionForm action={checkShop.bind(null, ctx.projectId)} className="flex flex-wrap items-end gap-3">
            <Field label="Product page" name="url" hint="Leave blank to use one from your list. Uses one page check." className="min-w-0 flex-1">
              <Input name="url" placeholder={`https://${ctx.project.domain}/products/…`} />
            </Field>
            <Submit pending="Checking…">{a ? "Check again" : "Check"}</Submit>
          </ActionForm>
        )}
      </Card>
      {a && (
        <>
          <Grid cols={3}>
            <Stat hero label="Readiness score" value={a.score} evidence="Observed" detail={`Out of 100. Checked ${ago(a.finished_at)}`} />
            <Stat label="Problems" value={checks.filter((c) => c.result === "fail").length} evidence="Observed" detail={`Of ${checks.length} checks`} />
            <Stat label="Page" value="Checked" detail={<span className="break-all">{a.target}</span>} />
          </Grid>
          <Card title="What we found">
            <ul className="divide-y divide-line">
              {checks.map((c) => (
                <li key={c.id} className="py-3 first:pt-0">
                  <p className="font-semibold">
                    {c.label} <Badge tone={RESULT[c.result][0]}>{RESULT[c.result][1]}</Badge>
                    {!c.weight && <span className="text-sm font-normal text-muted"> Not part of the score</span>}
                  </p>
                  <p className="text-muted">{c.found}</p>
                  {c.result !== "pass" && <p className="mt-1">{c.fix}</p>}
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </Stack>
  );
}
async function Ads({ ctx, f, q, base }: Props) {
  const a = await adLibrary(ctx, f, { search: q.q });
  return (
    <Stack className="space-y-6">
      <Grid cols={3}>
        <Stat
          hero
          label="Answers with an advert"
          value={a.answers ? percent(a.answersWithAds / a.answers) : "No data"}
          evidence="Observed"
          detail={`${number(a.answersWithAds)} of ${plural(a.answers, "answer")}`}
        />
        <Stat label="Different adverts" value={a.ads.length} evidence="Observed" detail="By title and website" />
        <Stat
          label="From competitors"
          value={a.ads.filter((x) => x.rival).length}
          evidence="Observed"
          detail={a.ads.some((x) => x.own) ? "Your own adverts were seen too" : "None of your own were seen"}
        />
      </Grid>
      <form method="get" className="flex flex-wrap gap-2">
        <input type="hidden" name="view" value="ads" />
        <Input name="q" type="search" defaultValue={q.q} placeholder="Search adverts" aria-label="Search adverts" className="w-64" />
      </form>
      {a.ads.length ? (
        <Grid>
          {a.ads.slice(0, 60).map((x) => (
            <Card
              key={`${x.domain}${x.title}`}
              title={x.title}
              note={x.domain ?? x.advertiser}
              action={x.own ? <Badge tone="beam">Yours</Badge> : x.rival ? <Badge tone="warn">{x.rival}</Badge> : undefined}
            >
              {x.snippet && <p>{x.snippet}</p>}
              <p className="mt-2 text-sm text-muted">
                Seen beside {plural(x.times, "answer")}, {shortDate(x.first)} to {shortDate(x.last)}, in{" "}
                {x.engines.map((e) => (
                  <span key={e} className="mr-1 inline-block">
                    <EngineLabel id={e} />
                  </span>
                ))}
              </p>
              <More summary={plural(x.prompts.length, "prompt")}>
                <ul className="list-disc pl-5 text-sm">
                  {x.prompts.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </More>
            </Card>
          ))}
        </Grid>
      ) : (
        <EmptyState title="No adverts seen">Not every assistant shows adverts, and they do not appear for every person or country. We list any we see beside your tracked questions.</EmptyState>
      )}
      <p className="text-sm text-muted">
        <EvidenceTag kind="Observed" /> We check signed out and without a history, so people may see different adverts. To put your own adverts next to pages AI links to, see{" "}
        <TextLink href={`${base}/sources?view=places`}>places to advertise</TextLink>.
      </p>
    </Stack>
  );
}
