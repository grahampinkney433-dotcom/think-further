import type { Metadata } from "next";
import type { ReactNode } from "react";
import { saveAttribution, trackSearchTerms } from "@/app/actions/money";
import { BarList, LineChart } from "@/components/chart";
import { link, queryOf } from "@/components/data";
import { ActionForm, AutoSelect, Submit } from "@/components/form";
import { Badge, ButtonLink, Card, Check, EmptyState, EvidenceTag, Field, Grid, Input, More, Notice, PageHeader, Select, Stack, Stat, Table, Tabs, Td, Term, TextLink } from "@/components/ui";
import { SavedViews } from "@/components/views";
import { CHANNELS, ENGINE_LABELS, type Span } from "@/lib/attribution";
import { ENGINES, engineName, integrations } from "@/lib/config";
import { comingSoon } from "@/lib/features";
import { money, number, percent, plural, shortDate } from "@/lib/format";
import type { Rate } from "@/lib/metrics";
import { requireProject } from "@/services/auth";
import type { Ctx } from "@/services/context";
import { before, beforeLabel, type Filter, filterFrom } from "@/services/measure";
import { type PaidGroup, paidAndAi } from "@/services/paid";
import { type Basis, CUTS, type Cut, cut, market, overviewWithTrend, promptWorth, quality, reconcile, revenueSeries, type Split, searchInfluence, settings } from "@/services/revenue";

export const metadata: Metadata = { title: "Revenue" };
const VIEWS = [
  ["", "Overview"],
  ["quality", "Quality"],
  ["prompts", "Worth of each prompt"],
  ["paid", "Paid and AI"],
  ["check", "Check the totals"],
  ["settings", "How we count"],
] as const;
const aiName = (id: string) => ENGINE_LABELS[id] ?? (ENGINES.some((e) => e.id === id) ? engineName(id) : id);
const span = (s: Span | null, currency: string): string => (s ? `${money(Math.round(s.low), currency)} to ${money(Math.round(s.high), currency)}` : "Not enough data");
const pct = (r: Rate | null) => (r?.value == null ? "No data" : percent(r.value, r.value < 0.1 ? 1 : 0));

/** Observed, declared and both, side by side. The three are never added up without saying so. */
function Layers({ s, currency, noun, showMoney = true }: { s: Split; currency: string; noun: string; showMoney?: boolean }) {
  const row = (label: ReactNode, x: { n: number; value: number }, strong?: boolean) => (
    <tr className={strong ? "font-semibold" : undefined}>
      <Td>{label}</Td>
      <Td>{number(x.n)}</Td>
      {showMoney && <Td>{money(x.value, currency)}</Td>}
      <Td>{s.total.n ? percent(showMoney ? (s.total.value ? x.value / s.total.value : 0) : x.n / s.total.n, 1) : "No data"}</Td>
    </tr>
  );
  return (
    <>
      <Table caption={`AI ${noun} by type of evidence`} head={["Evidence", noun[0].toUpperCase() + noun.slice(1), ...(showMoney ? ["Value"] : []), `Share of all ${noun}`]}>
        {row(<EvidenceTag kind="Observed" />, s.observed)}
        {row(<EvidenceTag kind="Declared" />, s.declared)}
        {row("In both", s.both)}
        {row("Either one, counted once", s.either, true)}
      </Table>
      {s.asked > 0 && (
        <p className="mt-2 text-sm text-muted">
          {plural(s.asked, "customer")} out of {number(s.total.n)} answered “How did you hear about us?”.
        </p>
      )}
    </>
  );
}

async function Overview({ ctx, f, base, by, kind }: { ctx: Ctx; f: Filter; base: string; by: Cut; kind: "order" | "lead" }) {
  const [{ now, old, headline: h, oldHeadline }, weeks, influence] = await Promise.all([overviewWithTrend(ctx, f), revenueSeries(ctx, f), searchInfluence(ctx)]);
  const cur = now.currency;
  const nothing = !h && !now.leads.total.n && !now.site && !now.google && !now.loose.answers;
  if (nothing)
    return (
      <EmptyState title="Connect your sales data" action={<ButtonLink href={`${base}/settings/integrations`}>Connect a tool</ButtonLink>}>
        Link your shop{comingSoon("ga4") ? " or your CRM" : ", your CRM or Google Analytics"} and this page shows how many orders and leads came from AI assistants. No tools? Upload a CSV file.
      </EmptyState>
    );
  const rows = now.orders.total.n || now.leads.total.n ? await cut(ctx, f, by, kind, 25) : [];
  const covered = now.since !== null && now.since <= before(f).from;
  const change = h && covered && oldHeadline?.observed ? (h.observed - oldHeadline.observed) / oldHeadline.observed : null;
  const steps = [
    ["Leads", now.leads],
    ["Qualified leads", now.qualified],
    ["Open pipeline", now.pipeline],
    ["Won", now.won],
  ] as const;
  return (
    <Stack className="space-y-6">
      <Grid cols={3}>
        {h && (
          <>
            <Stat
              hero
              label="AI revenue"
              value={money(h.observed, cur)}
              evidence="Observed"
              detail={`From ${{ orders: "your shop's orders", deals: "deals you won", analytics: "your analytics tool" }[h.from]}`}
              trend={
                change === null || Math.min(now.orders.observed.n || 99, old.orders.observed.n || 99) < 10
                  ? null
                  : { direction: change > 0.02 ? "up" : change < -0.02 ? "down" : "flat", text: `${percent(Math.abs(change))} on ${beforeLabel(f)}`, good: change > 0 }
              }
            />
            <Stat label={<Term k="ai_revenue_share">AI revenue share</Term>} value={percent(h.share, 1)} evidence="Observed" detail={`Of ${money(h.total, cur)} in total`} />
          </>
        )}
        {now.orders.total.n > 0 && (
          <Stat
            label="Customers who said AI"
            value={money(now.orders.declared.value, cur)}
            evidence="Declared"
            detail={`${plural(now.orders.declared.n, "order")}. ${now.orders.both.n} of them we also saw arrive from AI.`}
          />
        )}
        {now.site && (
          <Stat
            label="Visits from AI assistants"
            value={number(now.site.ai.sessions)}
            evidence="Observed"
            detail={`${percent(now.site.ai.sessions / (now.site.all.sessions || 1), 1)} of all visits, from ${now.site.system === "ga4" ? "Google Analytics" : "Adobe Analytics"}`}
          />
        )}
        {now.google && (
          <Stat label="Clicks from Google's AI answers" value={number(now.google.clicks)} evidence="Observed" detail={`Shown ${number(now.google.impressions)} times, from Search Console`} />
        )}
      </Grid>
      <Notice title="What these numbers leave out">
        Observed is the least AI brought you, not all of it. Some AI apps hide where a visitor came from. Google Analytics counts clicks from Google's AI Overviews and AI Mode as Organic Search, so we
        cannot say what those visitors spent.
        {now.google ? " Search Console tells us how many clicks there were, which is why they are shown on their own." : ""}
      </Notice>
      {now.unconverted > 0 && (
        <Notice tone="warn">{plural(now.unconverted, "order or lead", "orders or leads")} left out of the money totals, because we have no exchange rate for the currency.</Notice>
      )}
      {weeks.length > 2 && (
        <Card title="AI revenue each week" note="The last point may be a part week.">
          <LineChart
            title="AI revenue each week"
            format="money"
            currency={cur}
            series={[
              { name: "Observed", own: true, points: weeks.map((w) => ({ day: w.day, value: w.observed })) },
              { name: "Declared only", points: weeks.map((w) => ({ day: w.day, value: w.declared })) },
            ]}
          />
        </Card>
      )}
      <Grid>
        {now.orders.total.n > 0 && (
          <Card title="AI orders, by evidence">
            <Layers s={now.orders} currency={cur} noun="orders" />
          </Card>
        )}
        {now.leads.total.n > 0 && (
          <Card title="AI leads, by evidence">
            <Layers s={now.leads} currency={cur} noun="leads" showMoney={false} />
          </Card>
        )}
        {now.loose.answers > 0 && (
          <Card title="“How did you hear about us?”" note="Answers we could not match to an order or lead.">
            <p>
              {number(now.loose.ai)} of {plural(now.loose.answers, "answer")} named an AI assistant. <EvidenceTag kind="Declared" />
            </p>
          </Card>
        )}
      </Grid>
      {now.leads.total.n + now.won.total.n > 0 && (
        <Card title="From lead to sale">
          <Table caption="Lead stages" head={["Stage", "All", "From AI (observed)", "Share", "Said AI (declared)"]}>
            {steps.map(([label, s], i) => (
              <tr key={label}>
                <Td className="font-medium">{label}</Td>
                <Td>{i < 2 ? number(s.total.n) : `${money(s.total.value, cur)} (${s.total.n})`}</Td>
                <Td>{i < 2 ? number(s.observed.n) : `${money(s.observed.value, cur)} (${s.observed.n})`}</Td>
                <Td>{s.total.n ? percent(i < 2 ? s.observed.n / s.total.n : s.total.value ? s.observed.value / s.total.value : 0, 1) : "No data"}</Td>
                <Td>{i < 2 ? number(s.declared.n) : `${money(s.declared.value, cur)} (${s.declared.n})`}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {rows.length > 0 && (
        <Card
          title="Where it comes from"
          action={
            <form method="get" className="flex flex-wrap gap-2">
              {Object.entries(queryOf(f as never)).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
              <AutoSelect name="by" label="Split by" value={by} options={(Object.keys(CUTS) as Cut[]).map((k) => ({ value: k, label: CUTS[k] }))} />
              {now.leads.total.n > 0 && now.orders.total.n > 0 && (
                <AutoSelect
                  name="kind"
                  label="Count"
                  value={kind}
                  options={[
                    { value: "order", label: "Orders" },
                    { value: "lead", label: "Leads" },
                  ]}
                />
              )}
            </form>
          }
        >
          <Table caption={`Split by ${CUTS[by]}`} head={[CUTS[by], "AI (observed)", "AI value", "Said AI (declared)", "All", ...(by === "engine" ? [] : ["AI share"])]}>
            {rows.map((r) => (
              <tr key={r.key}>
                <Td className="max-w-md break-words font-medium">{by === "engine" ? aiName(r.key) : r.key}</Td>
                <Td>{number(r.observed.n)}</Td>
                <Td>{money(r.observed.value, cur)}</Td>
                <Td>{number(r.declared.n)}</Td>
                <Td>{money(r.total.value, cur)}</Td>
                {by !== "engine" && <Td>{r.total.value ? percent(r.observed.value / r.total.value, 1) : "No data"}</Td>}
              </tr>
            ))}
          </Table>
          {by === "product" && <p className="mt-2 text-sm text-muted">An order with several products is shared equally between them.</p>}
        </Card>
      )}
      <Card title="Does being named more bring more searches for you?" action={<EvidenceTag kind="Estimated" />}>
        {influence.state === "not_enough" ? (
          <p className="text-muted">Not enough data. {influence.why}</p>
        ) : influence.state === "link" ? (
          <p>
            Over {influence.weeks} weeks, each extra point of mention rate went with a rise of {percent(influence.perPoint.low, 1)} to {percent(influence.perPoint.high, 1)} in searches for your name
            the week after, once seasons were taken out. That would explain {percent(influence.explained.low)} to {percent(influence.explained.high)} of the change in those searches since we started.
          </p>
        ) : (
          <p>
            No clear link yet over {influence.weeks} weeks.{" "}
            {influence.holdoutMoves ? "Prompts you did not work on moved in the same way, so something else is likely behind both." : "The likely range includes no effect at all."}
          </p>
        )}
        <More summary="How we work this out">
          <p className="text-muted">
            We compare the change in your mention rate one week with the change in Google clicks on your name the next. We divide those by clicks on searches without your name, which takes out
            seasons. Tag a few prompts “holdout” and leave them alone: if they show the same pattern, we say there is no clear link. A link is not proof.
          </p>
        </More>
      </Card>
    </Stack>
  );
}

async function QualityView({ ctx, f }: { ctx: Ctx; f: Filter }) {
  const [rows, s] = await Promise.all([quality(ctx, f), settings(ctx)]);
  if (!rows.length)
    return <EmptyState title="No data in these dates">{comingSoon("ga4") ? "Connect a shop or a CRM, or upload a file, first." : "Connect a shop, a CRM or Google Analytics first."}</EmptyState>;
  const m = (v: number | null) => (v === null ? "No data" : money(v, s.currency));
  const ai = rows.find((r) => r.channel === "ai");
  return (
    <Card title="Are AI customers any good?" note="How people who came from AI assistants compare with everyone else." action={<EvidenceTag kind="Observed" />}>
      {ai && !ai.enough && (
        <Notice tone="warn">
          Only {plural(Math.max(ai.orders, ai.leads), "AI order or lead", "AI orders or leads")} in these dates. Wait for at least {integrations.minOrdersForQuality} before you rely on this.
        </Notice>
      )}
      <Table
        caption="Quality by channel"
        head={["Came from", "Visits that bought or enquired", "Orders", "Average order", "New customers", "Refunded", "Margin", "Spend per customer so far", "Leads", "Leads that became sales"]}
      >
        {rows.map((r) => (
          <tr key={r.channel} className={r.channel === "ai" ? "font-semibold" : undefined}>
            <Td className="whitespace-nowrap">{r.channel === "unknown" ? "Not known" : CHANNELS[r.channel]}</Td>
            <Td>{pct(r.conversion)}</Td>
            <Td>
              {number(r.orders)}
              {!r.enough && <span className="block text-sm font-normal text-muted">Too few to compare</span>}
            </Td>
            <Td>{m(r.orderValue)}</Td>
            <Td>{pct(r.newShare)}</Td>
            <Td>{pct(r.refunds)}</Td>
            <Td>{r.margin === null ? "No data" : percent(r.margin)}</Td>
            <Td>{m(r.lifetime)}</Td>
            <Td>{number(r.leads)}</Td>
            <Td>{pct(r.leadToSale)}</Td>
          </tr>
        ))}
      </Table>
      <p className="mt-3 text-sm text-muted">Spend per customer adds up every order a person has made and credits it to how they first arrived. Margin needs product costs from your shop.</p>
    </Card>
  );
}

const BASIS: Record<Basis, string> = { yours: "Your figure", measured: "Measured from your data", guess: "Our cautious guess" };
async function PromptsView({ ctx, f, base }: { ctx: Ctx; f: Filter; base: string }) {
  const [w, brands] = await Promise.all([promptWorth(ctx, f), market(ctx, f)]);
  const cur = w.assumed.currency,
    a = w.assumed;
  const range = (s: Span) => `${percent(s.low, 1)} to ${percent(s.high, 1)}`;
  return (
    <Stack className="space-y-6">
      <Notice title="These are estimates">
        They help you choose what to work on first. They are not money you have earned, and we never add them to your observed revenue.
        {!a.orderValue && (
          <>
            {" "}
            To see values in money, connect your shop or <TextLink href={link(`${base}/revenue`, { view: "settings" })}>enter an average order value</TextLink>.
          </>
        )}
      </Notice>
      <Card title="What goes into the estimate" action={<TextLink href={link(`${base}/revenue`, { view: "settings" })}>Change these</TextLink>}>
        <Table caption="Assumptions" head={["Assumption", "Low to high", "Where it comes from"]}>
          <tr>
            <Td>People who click through from an answer that names you</Td>
            <Td>{range(a.click)}</Td>
            <Td>{BASIS[a.basis.click]}</Td>
          </tr>
          <tr>
            <Td>Of those, people who buy</Td>
            <Td>{range(a.conversion)}</Td>
            <Td>{BASIS[a.basis.conversion]}</Td>
          </tr>
          <tr>
            <Td>Average order</Td>
            <Td>{a.orderValue ? span(a.orderValue, cur) : "Not enough data"}</Td>
            <Td>{a.orderValue ? BASIS[a.basis.orderValue] : `Needs ${integrations.minOrdersForQuality} orders`}</Td>
          </tr>
        </Table>
      </Card>
      <Card
        title={<Term k="revenue_at_risk">Revenue to win</Term>}
        note={
          w.total
            ? `All prompts together: ${span(w.total, cur)} a month.${w.missingDemand ? ` ${plural(w.missingDemand, "prompt")} left out, because we do not know how many people ask.` : ""}`
            : "We need a demand figure for each prompt and an average order value."
        }
        action={<EvidenceTag kind="Estimated" />}
      >
        {w.rows.length ? (
          <Table caption="Worth of each prompt" head={["Prompt", "Asked each month", "You are named in", "Likely brings you each month", "Could add each month"]}>
            {w.rows.slice(0, 100).map((r) => (
              <tr key={r.id}>
                <Td>
                  <TextLink href={`${base}/prompts/${r.id}`}>{r.text}</TextLink>
                  {r.topic && <span className="block text-sm text-muted">{r.topic}</span>}
                </Td>
                <Td>{r.demand === null ? "Not known" : number(r.demand)}</Td>
                <Td>{percent(r.mentionRate)}</Td>
                <Td>{r.value ? span(r.value, cur) : "No sales data"}</Td>
                <Td>{span(r.win, cur)}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-muted">Add prompts first.</p>
        )}
        <More summary="How we work this out">
          <div className="space-y-2 text-muted">
            <p>“Could add” is demand × how often you are missing × click rate × buying rate × average order.</p>
            <p>
              “Likely brings you” shares out the AI orders in these dates, as a monthly figure ({span(w.aiRevenue, cur)}). The low figure counts only orders that landed on a page the prompt's answers
              link to. The high figure also shares out the rest of the orders from the same assistant. Together they never come to more than your AI revenue.
            </p>
          </div>
        </More>
      </Card>
      {brands.length > 0 && (
        <Card
          title="Who wins the demand"
          note="How much of the demand behind your prompts each brand is named for. The money column uses your order value for everyone, so read it as a comparison and not as anyone's real sales."
          action={<EvidenceTag kind="Estimated" />}
        >
          <BarList
            title="Share of AI demand"
            rows={brands.map((b) => ({
              label: b.brand,
              own: b.own,
              value: (b.share.low + b.share.high) / 2,
              low: b.share.low,
              high: b.share.high,
              detail: b.revenue ? `${span(b.revenue, cur)} a month` : undefined,
            }))}
          />
        </Card>
      )}
    </Stack>
  );
}

const PAID: Record<PaidGroup, { title: string; note: string }> = {
  overlap: {
    title: "You pay, and AI already names you",
    note: "AI assistants name you in most answers here. Try lowering spend on these in one region for four weeks and watch total orders. Do not cut everywhere at once: people who use AI and people who click adverts may not be the same people.",
  },
  cover: { title: "AI leaves you out, and adverts cover the gap", note: "Keep these adverts running while you work on being named. These are good prompts to improve first." },
  untracked: { title: "Not tracked yet", note: "You pay for these searches, and we do not know what AI says about them. Tick the ones that matter and we will track them." },
  middle: { title: "In between", note: "You are named in some answers, or there are too few answers to be sure." },
};
async function PaidView({ ctx, f, base, canWrite }: { ctx: Ctx; f: Filter; base: string; canWrite: boolean }) {
  const p = await paidAndAi(ctx, f);
  if (!p.rows.length && comingSoon("google_ads"))
    return (
      <EmptyState title="Google Ads is coming soon" action={<ButtonLink href={`${base}/settings/integrations`}>Upload a file</ButtonLink>}>
        For now, upload your search terms report from Google Ads as a CSV file. This page then shows where you pay for clicks that AI assistants already bring you.
      </EmptyState>
    );
  if (!p.rows.length)
    return (
      <EmptyState title="Connect Google Ads" action={<ButtonLink href={`${base}/settings/integrations#google_ads`}>Connect Google Ads</ButtonLink>}>
        See where you pay for clicks that AI assistants already bring you, and where adverts should cover for you. We only read. We never change bids or budgets.
      </EmptyState>
    );
  return (
    <Stack className="space-y-6">
      <p className="text-muted">
        {money(p.total, p.currency)} of spend across {plural(p.rows.length, "search term")} in {plural(p.months.length, "month")}. We only read your account. Nothing here changes a bid or a budget.
      </p>
      <Grid cols={4}>
        {(Object.keys(PAID) as PaidGroup[]).map((g) => (
          <Stat key={g} label={PAID[g].title} value={money(p.spend[g], p.currency)} evidence="Observed" detail={p.total ? `${percent(p.spend[g] / p.total)} of spend` : undefined} />
        ))}
      </Grid>
      {(Object.keys(PAID) as PaidGroup[]).map((g) => {
        const rows = p.rows.filter((r) => r.group === g).slice(0, 40);
        if (!rows.length) return null;
        const pick = g === "untracked" && canWrite;
        const table = (
          <Table
            caption={PAID[g].title}
            head={[...(pick ? ["Track"] : []), "Search term", "Spend", "Clicks", "Conversions", "Conversion value", ...(g === "untracked" ? [] : ["Closest prompt", "Named in"])]}
          >
            {rows.map((r) => (
              <tr key={r.term}>
                {pick && (
                  <Td>
                    <input type="checkbox" name="term" value={r.term} aria-label={`Track ${r.term}`} className="size-4 accent-action" />
                  </Td>
                )}
                <Td className="font-medium">{r.term}</Td>
                <Td>{money(r.cost, p.currency)}</Td>
                <Td>{number(r.clicks)}</Td>
                <Td>{number(r.conversions)}</Td>
                <Td>{money(r.value, p.currency)}</Td>
                {g !== "untracked" && (
                  <>
                    <Td>{r.prompt && <TextLink href={`${base}/prompts/${r.prompt.id}`}>{r.prompt.text}</TextLink>}</Td>
                    <Td>{pct(r.mentionRate)}</Td>
                  </>
                )}
              </tr>
            ))}
          </Table>
        );
        return (
          <Card key={g} title={PAID[g].title} note={PAID[g].note}>
            {pick ? (
              <ActionForm action={trackSearchTerms.bind(null, ctx.projectId)} className="space-y-3">
                {table}
                <Submit>Track the ticked terms</Submit>
              </ActionForm>
            ) : (
              table
            )}
          </Card>
        );
      })}
    </Stack>
  );
}

async function CheckView({ ctx, f }: { ctx: Ctx; f: Filter }) {
  const r = await reconcile(ctx, f);
  const big = r.rows.some((x) => x.difference !== null && Math.abs(x.difference) > 0.3);
  return (
    <Stack className="space-y-6">
      <Card title="Your shop against your analytics" note="We treat your shop as the truth. Analytics tools usually see less, because some visitors refuse cookies or block them.">
        {r.rows.length ? (
          <>
            {big && (
              <Notice tone="warn">
                Some months differ by more than 30%. Check that the right analytics account is connected, and that it records tax, postage and refunds the same way as your shop.
              </Notice>
            )}
            <Table caption="Shop and analytics totals by month" head={["Month", "Shop orders", "Shop revenue", "Analytics purchases", "Analytics revenue", "Difference", "Channels add up?"]}>
              {r.rows.map((m) => (
                <tr key={m.month}>
                  <Td className="font-medium">{m.month}</Td>
                  <Td>{m.store ? number(m.store.n) : "No data"}</Td>
                  <Td>{m.store ? money(m.store.value, r.currency) : "No data"}</Td>
                  <Td>{m.site ? number(m.site.n) : "No data"}</Td>
                  <Td>{m.site ? money(m.site.value, r.currency) : "No data"}</Td>
                  <Td>{m.difference === null ? "" : percent(m.difference, 1)}</Td>
                  <Td>{!m.store ? "" : Math.abs(m.parts - m.store.value) < 0.05 ? <Badge tone="good">Yes</Badge> : <Badge tone="bad">No</Badge>}</Td>
                </tr>
              ))}
            </Table>
          </>
        ) : (
          <p className="text-muted">Connect a shop and Google Analytics to compare them.</p>
        )}
      </Card>
      {r.systems.length > 0 && (
        <Card title="Where the orders came from">
          <Table caption="Order sources" head={["Source", "Orders", "Revenue", "First", "Last", "No exchange rate"]}>
            {r.systems.map((x) => (
              <tr key={x.system}>
                <Td className="font-medium">{{ shopify: "Shopify", woocommerce: "WooCommerce", csv: "Uploaded file" }[x.system as string] ?? x.system}</Td>
                <Td>{number(x.n)}</Td>
                <Td>{money(x.v, r.currency)}</Td>
                <Td>{shortDate(x.first)}</Td>
                <Td>{shortDate(x.last)}</Td>
                <Td>{x.unconverted || "None"}</Td>
              </tr>
            ))}
          </Table>
          {r.systems.length > 1 && <p className="mt-2 text-sm text-muted">If an uploaded order has the same number as one from your shop, we count it once.</p>}
        </Card>
      )}
    </Stack>
  );
}

async function SettingsView({ ctx }: { ctx: Ctx }) {
  const s = await settings(ctx);
  const pair = (k: "click_rate" | "conversion_rate" | "order_value", label: string, hint: string, scale = 1) => (
    <fieldset>
      <legend className="font-medium">{label}</legend>
      <div className="mt-1 flex items-center gap-2">
        <Input name={`${k}_low`} aria-label={`${label}, low`} inputMode="decimal" className="max-w-28" placeholder="Low" defaultValue={s[k] ? String(+(s[k].low * scale).toFixed(4)) : ""} />
        <span>to</span>
        <Input name={`${k}_high`} aria-label={`${label}, high`} inputMode="decimal" className="max-w-28" placeholder="High" defaultValue={s[k] ? String(+(s[k].high * scale).toFixed(4)) : ""} />
      </div>
      <p className="mt-1 text-sm text-muted">{hint}</p>
    </fieldset>
  );
  return (
    <Card title="How we count" note="Changes apply straight away, to past dates too.">
      <ActionForm action={saveAttribution.bind(null, ctx.projectId)} className="space-y-6">
        <Grid cols={3}>
          <Field label="Which visit gets the credit?" name="model">
            <Select
              name="model"
              defaultValue={s.model}
              options={[
                { value: "last", label: "The last visit before buying" },
                { value: "first", label: "The first visit" },
                { value: "any", label: "Any visit from AI" },
              ]}
            />
          </Field>
          <Field label="Days a visit can count for" name="window_days" hint="1 to 180">
            <Input name="window_days" type="number" min={1} max={180} defaultValue={s.window_days} />
          </Field>
          <Field label="Show money in" name="currency" hint="Converted with the European Central Bank rate on the day of the order">
            <Select name="currency" defaultValue={s.currency} options={["GBP", "EUR", "USD", "AUD", "CAD", "NZD", "CHF", "SEK", "NOK", "DKK", "PLN", "JPY", "INR", "ZAR", "SGD"]} />
          </Field>
        </Grid>
        <Check name="include_refunds" defaultChecked={s.include_refunds} label="Take refunds off revenue" />
        <div>
          <h3 className="mb-1 text-lg">Figures for estimates</h3>
          <p className="mb-4 text-muted">Leave these empty and we use your own data where there is enough, or a cautious guess.</p>
          <Grid cols={3}>
            {pair("click_rate", "Click rate, %", `Our guess: ${integrations.estimateDefaults.clickRate.map((v) => v * 100).join(" to ")}%`, 100)}
            {pair("conversion_rate", "Buying rate, %", `Our guess: ${integrations.estimateDefaults.conversionRate.map((v) => v * 100).join(" to ")}%`, 100)}
            {pair("order_value", `Average order, ${s.currency}`, "Selling to businesses? Use the average deal.")}
          </Grid>
        </div>
        <Submit>Save</Submit>
      </ActionForm>
    </Card>
  );
}

export default async function Revenue({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const q = await searchParams;
  const f = filterFrom({ ...q, range: q.range ?? "90" });
  const view = VIEWS.find(([k]) => k === q.view)?.[0] ?? "";
  const base = `/p/${projectId}`;
  const canWrite = ["owner", "admin", "editor"].includes(ctx.role);
  const by = (Object.keys(CUTS) as string[]).includes(q.by) ? (q.by as Cut) : "engine";
  return (
    <>
      <PageHeader title="Revenue" intro="Is AI search making you money? Every number says how we know it." />
      <Tabs label="Revenue views" current={view} items={VIEWS.map(([key, label]) => ({ key, label, href: link(`${base}/revenue`, queryOf(f), { view: key }) }))} />
      <SavedViews ctx={ctx} page="revenue" query={q} />
      {view !== "settings" && (
        <form method="get" className="no-print mb-5">
          {view && <input type="hidden" name="view" value={view} />}
          <AutoSelect
            name="range"
            label="Dates"
            value={f.range === "custom" ? "" : f.range}
            options={[
              ...(f.range === "custom" ? [{ value: "", label: `${shortDate(f.from)} to ${shortDate(f.to)}` }] : []),
              { value: "28", label: "Last 28 days" },
              { value: "90", label: "Last 90 days" },
              { value: "365", label: "Last 12 months" },
            ]}
          />
        </form>
      )}
      {view === "" && <Overview ctx={ctx} f={f} base={base} by={by} kind={q.kind === "lead" ? "lead" : "order"} />}
      {view === "quality" && <QualityView ctx={ctx} f={f} />}
      {view === "prompts" && <PromptsView ctx={ctx} f={f} base={base} />}
      {view === "paid" && <PaidView ctx={ctx} f={f} base={base} canWrite={canWrite} />}
      {view === "check" && <CheckView ctx={ctx} f={f} />}
      {view === "settings" && <SettingsView ctx={ctx} />}
    </>
  );
}
