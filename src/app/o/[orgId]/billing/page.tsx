import type { Metadata } from "next";
import { checkout, portal } from "@/app/actions/org";
import { ActionForm, Refresh, Submit } from "@/components/form";
import { Badge, Card, cx, Grid, Meter, Notice, PageHeader, Stack, Term, TextLink } from "@/components/ui";
import { PAID_PLAN_IDS, plan, plans } from "@/lib/config";
import { date, money, number } from "@/lib/format";
import { one, type SearchParams } from "@/lib/next";
import { requireOrg } from "@/services/auth";
import { planPrice, trialAvailable } from "@/services/billing";
import { usage } from "@/services/quota";

export const metadata: Metadata = { title: "Plan and billing" };
export default async function Billing({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: SearchParams }) {
  const { orgId } = await params;
  const { ctx } = await requireOrg(orgId);
  const q = await searchParams;
  const [used, trial] = await Promise.all([usage(ctx), trialAvailable(ctx)]);
  const sub = ctx.organisation.subscription;
  const live = ["trialing", "active", "past_due", "unpaid"].includes(sub?.status);
  const canBuy = ctx.role === "owner" || ctx.role === "admin";
  const currency = one(q.currency) === "gbp" || (!q.currency && ctx.organisation.currency === "GBP" && plans.gbpOptionEnabled) ? "gbp" : "usd";
  const wanted = one(q.plan);
  const firstCharge = date(new Date(Date.now() + plans.trialDays * 86_400_000));
  const meters: [string, number, number, string?][] = [
    ["Prompts tracked", used.promptsUsed, used.promptsLimit],
    ["Projects", used.projectsUsed, used.projectsLimit],
    ["Page checks this month", used.auditsUsed, used.auditsLimit],
    ["Action credits this month", used.creditsUsed, used.creditsLimit],
  ];
  return (
    <>
      <PageHeader title="Plan and billing" intro="Every feature is on every plan. Plans differ only by how much you track." />
      <Stack>
        {one(q.started) && !live && (
          <Notice title="Setting up your plan">
            Stripe is confirming your card. This page will update by itself. <Refresh seconds={3} />
          </Notice>
        )}
        {one(q.started) && live && (
          <Notice tone="good" title="You are all set">
            Your plan is live and tracking starts within the hour. <TextLink href="/start">Go to your home page</TextLink>
          </Notice>
        )}
        {one(q.cancelled) && <Notice>No payment was taken. You can pick a plan whenever you are ready.</Notice>}
        {ctx.access.reason && ctx.access.level !== "full" && <Notice tone="warn">{ctx.access.reason}</Notice>}
        {live && (
          <Card
            title={sub.status === "trialing" ? "Free trial" : `${plan(sub.plan).name} plan`}
            action={
              <Badge tone={sub.status === "active" || sub.status === "trialing" ? "good" : "bad"}>
                {{ trialing: "Trial", active: "Active", past_due: "Payment failed", unpaid: "Payment failed" }[sub.status as string]}
              </Badge>
            }
          >
            <p>
              {sub.cancel_at_period_end
                ? `Cancelled. You have access until ${date(sub.current_period_end)}.`
                : sub.status === "trialing"
                  ? `Your ${plan(sub.plan).name} plan starts on ${date(sub.trial_ends_at)}, which is when we first take payment.`
                  : `Renews on ${date(sub.current_period_end)}.`}
            </p>
            {canBuy && (
              <div className="mt-4 flex flex-wrap gap-2">
                <ActionForm action={portal.bind(null, orgId, null)}>
                  <Submit variant="secondary">Card, invoices and details</Submit>
                </ActionForm>
                <ActionForm action={portal.bind(null, orgId, "update")}>
                  <Submit variant="secondary">Change plan</Submit>
                </ActionForm>
                {!sub.cancel_at_period_end && (
                  <ActionForm action={portal.bind(null, orgId, "cancel")}>
                    <Submit variant="danger">Cancel</Submit>
                  </ActionForm>
                )}
              </div>
            )}
          </Card>
        )}
        {ctx.access.level !== "locked" && (
          <Card title="What you have used">
            <dl className="grid gap-5 sm:grid-cols-2">
              {meters.map(([label, n, max]) => (
                <div key={label}>
                  <dt className="mb-1 flex justify-between">
                    <span>{label === "Action credits this month" ? <Term k="action_credits">{label}</Term> : label}</span>
                    <span>
                      {number(n)} of {number(max)}
                    </span>
                  </dt>
                  <dd>
                    <Meter value={n} max={max} label={label} tone={n >= max ? "warn" : "beam"} />
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        )}
        {!live && (
          <section aria-labelledby="plans">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="plans" className="text-2xl">
                  {trial.ok ? "Start your 7-day free trial" : "Choose a plan"}
                </h2>
                <p className="mt-1 text-muted">
                  {trial.ok
                    ? `You need a card, but pay nothing today. If you keep the plan, the first payment is on ${firstCharge}. We email you two days before.`
                    : `${trial.reason} You pay today, and can cancel any time.`}
                </p>
              </div>
              {plans.gbpOptionEnabled && (
                <p className="text-sm">
                  Show prices in{" "}
                  <TextLink href="?currency=gbp" aria-current={currency === "gbp" || undefined}>
                    pounds
                  </TextLink>{" "}
                  or{" "}
                  <TextLink href="?currency=usd" aria-current={currency === "usd" || undefined}>
                    dollars
                  </TextLink>
                </p>
              )}
            </div>
            <Grid cols={3}>
              {PAID_PLAN_IDS.map((id) => {
                const p = plan(id);
                const main = wanted ? wanted === id : id === "starter";
                return (
                  <div key={id} className={cx("flex flex-col rounded-card border bg-card p-6 shadow-card", main ? "border-2 border-beam" : "border-line")}>
                    <h3 className="text-xl">{p.name}</h3>
                    <p className="mt-2 font-display text-4xl font-semibold tracking-tight">
                      {money(planPrice(id, currency), currency)}
                      <span className="font-sans text-base font-normal tracking-normal text-muted"> a month</span>
                    </p>
                    <p className="text-sm text-muted">plus VAT or sales tax</p>
                    <ul className="my-5 flex-1 space-y-1.5">
                      <li>{p.prompts} prompts, checked daily on 4 AI engines</li>
                      <li>Perplexity checked weekly</li>
                      <li>
                        {p.projects} project{p.projects > 1 && "s"}, {p.countries === null ? "any number of countries" : `${p.countries} ${p.countries === 1 ? "country" : "countries"}`}
                      </li>
                      <li>{number(p.pageAudits)} page checks a month</li>
                      <li>{number(p.credits)} action credits a month</li>
                      <li>{p.retentionMonths} months of history</li>
                      <li>Unlimited competitors and people</li>
                      <li>{p.removeBranding ? "White-label reports, our name removed" : "Your branding on reports"}</li>
                    </ul>
                    {canBuy ? (
                      <ActionForm action={checkout.bind(null, orgId)}>
                        <input type="hidden" name="plan" value={id} />
                        <input type="hidden" name="currency" value={currency} />
                        <Submit variant={main ? "volt" : "secondary"} className="w-full" pending="Opening Stripe…">
                          {trial.ok ? `Start free trial` : `Choose ${p.name}`}
                        </Submit>
                      </ActionForm>
                    ) : (
                      <p className="text-sm text-muted">Ask an owner or admin to choose a plan.</p>
                    )}
                  </div>
                );
              })}
            </Grid>
          </section>
        )}
        <p className="text-sm text-muted">
          If you cancel, we keep your data for {plans.retentionDaysAfterCancel} days so you can come back, then delete it. You can{" "}
          <TextLink href={`/o/${orgId}/settings`}>export or delete it</TextLink> at any time.
        </p>
      </Stack>
    </>
  );
}
