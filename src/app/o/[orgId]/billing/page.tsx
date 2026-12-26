import type { Metadata } from "next";
import { checkout, leave, portal } from "@/app/actions/org";
import { ActionForm, Refresh, Submit } from "@/components/form";
import { Badge, Card, cx, Grid, Meter, Notice, PageHeader, Stack, Term, TextLink } from "@/components/ui";
import { PAID_PLAN_IDS, plan, plans } from "@/lib/config";
import { date, money, number } from "@/lib/format";
import { one, type SearchParams } from "@/lib/next";
import { requireOrg } from "@/services/auth";
import { AFTER_CANCEL, currentPrice, planPrice, TRIAL_PLAN, trialAvailable, trialTerms } from "@/services/billing";
import { usage } from "@/services/quota";
import { snapshotLinkOf } from "@/services/snapshots";

export const metadata: Metadata = { title: "Plan and billing" };
export default async function Billing({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: SearchParams }) {
  const { orgId } = await params;
  const { ctx } = await requireOrg(orgId);
  const q = await searchParams;
  const [used, trial] = await Promise.all([usage(ctx), trialAvailable(ctx)]);
  const sub = ctx.organisation.subscription;
  const live = ["trialing", "active", "past_due", "unpaid"].includes(sub?.status);
  const price = live ? await currentPrice(sub.stripe_subscription_id) : null;
  const canBuy = ctx.role === "owner" || ctx.role === "admin";
  const currency = one(q.currency) === "gbp" && plans.gbpOptionEnabled ? "gbp" : "usd";
  const wanted = one(q.plan);
  const t = plan("trial");
  const snapshot = await snapshotLinkOf(ctx.organisationId);
  const at = (c: string) => `?${new URLSearchParams({ ...(wanted ? { plan: wanted } : {}), currency: c })}`;
  const meters: [string, number, number, string?][] = [
    ["Prompts tracked", used.promptsUsed, used.promptsLimit],
    ["Projects", used.projectsUsed, used.projectsLimit],
    ["Page checks this month", used.auditsUsed, used.auditsLimit],
    ["Action credits this month", used.creditsUsed, used.creditsLimit],
  ];
  return (
    <>
      <PageHeader title="Plan and billing" intro="Every working feature is on every plan and in the trial. Plans differ only by how much you track." />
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
                ? `Cancelled. ${sub.status === "trialing" ? "We will not take any payment. " : ""}You have access until ${date(sub.current_period_end)}.`
                : sub.status === "trialing"
                  ? `On ${date(sub.trial_ends_at)} this becomes the ${plan(sub.plan).name} plan and we take the first payment${price ? ` of ${price} plus any VAT or sales tax` : ""}, then the same every month. We email you ${plans.trialReminderDaysBefore} days before.`
                  : ["past_due", "unpaid"].includes(sub.status)
                    ? `Your last payment${price ? ` of ${price} plus any VAT or sales tax` : ""} did not go through. We will try again. Update your card within ${plans.graceTrackingDays} days and nothing stops. After ${plans.graceDays} days the account becomes read-only until a payment goes through.`
                    : `Renews on ${date(sub.current_period_end)}${price ? ` for ${price} plus any VAT or sales tax` : ""}.`}
            </p>
            {sub.cancel_at_period_end && <p className="mt-2 text-muted">{AFTER_CANCEL}</p>}
            {canBuy && (
              <div className="mt-4 flex flex-wrap gap-2">
                <ActionForm action={portal.bind(null, orgId, null)}>
                  {["past_due", "unpaid"].includes(sub.status) ? <Submit>Update your card</Submit> : <Submit variant="secondary">Card, invoices and details</Submit>}
                </ActionForm>
                <ActionForm action={portal.bind(null, orgId, "update")}>
                  <Submit variant="secondary">Change plan</Submit>
                </ActionForm>
                <ActionForm action={leave.bind(null, orgId, !sub.cancel_at_period_end)}>
                  {sub.cancel_at_period_end ? (
                    <Submit>{sub.status === "trialing" ? "Keep my trial" : "Keep my plan"}</Submit>
                  ) : (
                    <Submit variant="danger">{sub.status === "trialing" ? "Cancel trial" : "Cancel plan"}</Submit>
                  )}
                </ActionForm>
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
          <section aria-labelledby="plans" className="space-y-6">
            {trial.ok && (
              <div className="rounded-card border-2 border-beam bg-card p-6 shadow-card">
                <h2 id="trial" className="text-2xl">
                  Start your {plans.trialDays}-day free trial
                </h2>
                <p className="mt-2 max-w-3xl">
                  Every working feature, with {t.prompts} questions checked daily on ChatGPT, Gemini, Google AI Overviews and Google AI Mode, and once on Perplexity. One trial for each website and
                  card.
                </p>
                <p className="mt-3 max-w-3xl font-medium">{trialTerms(currency)}</p>
                <p className="mt-1 text-muted">We email you {plans.trialReminderDaysBefore} days before the first payment. Cancelling takes one click, on this page.</p>
                {canBuy ? (
                  <ActionForm action={checkout.bind(null, orgId)} className="mt-5">
                    <input type="hidden" name="plan" value={TRIAL_PLAN} />
                    <input type="hidden" name="currency" value={currency} />
                    <Submit variant="volt" pending="Opening Stripe…">
                      Start free trial
                    </Submit>
                  </ActionForm>
                ) : (
                  <p className="mt-4 text-muted">Ask an owner or admin to start it.</p>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="plans" className="text-2xl">
                  {trial.ok ? "Need more from day one?" : "Choose a plan"}
                </h2>
                <p className="mt-1 text-muted">
                  {trial.ok ? "Choose a bigger plan and pay today, or start the trial and move up at any time." : `${trial.reason} You pay today, and can cancel at any time.`}
                </p>
              </div>
              {plans.gbpOptionEnabled && (
                <p className="text-sm">
                  Show prices in{" "}
                  <TextLink href={at("usd")} aria-current={currency === "usd" || undefined}>
                    dollars
                  </TextLink>{" "}
                  or{" "}
                  <TextLink href={at("gbp")} aria-current={currency === "gbp" || undefined}>
                    pounds
                  </TextLink>
                </p>
              )}
            </div>
            <Grid cols={3}>
              {PAID_PLAN_IDS.map((id) => {
                const inTrial = trial.ok && id === TRIAL_PLAN;
                const p = plan(id);
                const main = wanted ? wanted === id : id === TRIAL_PLAN;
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
                    {inTrial ? (
                      <p className="text-sm text-muted">This is what your free trial becomes.</p>
                    ) : canBuy ? (
                      <ActionForm action={checkout.bind(null, orgId)}>
                        <input type="hidden" name="plan" value={id} />
                        <input type="hidden" name="currency" value={currency} />
                        <Submit variant={main && !trial.ok ? "volt" : "secondary"} className="w-full" pending="Opening Stripe…">
                          {`Choose ${p.name}`}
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
          {snapshot && (
            <>
              {" "}
              You can also <TextLink href={snapshot}>open your free snapshot</TextLink>.
            </>
          )}
        </p>
      </Stack>
    </>
  );
}
