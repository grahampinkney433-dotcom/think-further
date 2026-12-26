import { brand } from "@brand/tokens";
import type Stripe from "stripe";
import { PAID_PLAN_IDS, type PlanId, plan, plans } from "@/lib/config";
import { asService, db, lock, type Row } from "@/lib/db";
import { domainOf } from "@/lib/domains";
import { appUrl, env, has } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { date, money } from "@/lib/format";
import { log } from "@/lib/log";
import { sendEmail } from "@/providers/email";
import { p } from "@/providers/email/layout";
import { type Currency, type Interval, planFromLookup, priceId, stripe } from "@/providers/stripe";
import { assertAdmin, audit, type OrgCtx } from "./context";

const DAY = 86_400_000;
export const billingReady = () => has("STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET");
export const planPrice = (id: PlanId, currency: Currency, interval: Interval = "month"): number => {
  const p = plan(id);
  return (currency === "gbp" ? p.priceGbp : p.priceUsd) * (interval === "year" ? plans.annualMonthsCharged : 1);
};

export const TRIAL_PLAN: PlanId = "starter";
/** The one description of what a trial costs and when. Used beside the button, on Stripe's card page and in emails. */
export function trialTerms(currency: Currency, from = Date.now()): string {
  const price = money(planPrice(TRIAL_PLAN, currency), currency);
  return `You need a card, but pay nothing today. On ${date(new Date(from + plans.trialDays * DAY))} it becomes the ${plan(TRIAL_PLAN).name} plan and we take ${price} plus any VAT or sales tax, then the same every month, unless you cancel first.`;
}

/** One trial per website and per card. The website is checked here; the card is only known once Stripe has it. */
export async function trialAvailable(ctx: OrgCtx): Promise<{ ok: boolean; reason: string | null }> {
  const [sub] = await db()`select stripe_subscription_id from subscriptions where organisation_id = ${ctx.organisationId}`;
  if (sub?.stripe_subscription_id) return { ok: false, reason: "This workspace has already had its free trial." };
  const [blocked] = await db()`select onboarding->>'trial_block' as reason from organisations where id = ${ctx.organisationId}`;
  if (blocked?.reason) return { ok: false, reason: blocked.reason };
  const projects = await db()`select domain from projects where organisation_id = ${ctx.organisationId}`;
  const domains = projects.map((p) => domainOf(p.domain)).filter((d): d is string => d !== null);
  const [claim] = await db()`select 1 from trial_claims where kind = 'domain' and value = any(${domains}) and organisation_id is distinct from ${ctx.organisationId}`;
  return claim ? { ok: false, reason: "This website has already had a free trial." } : { ok: true, reason: null };
}

/** What Stripe will charge next, read from the subscription itself because the customer may pay in either currency. */
export async function currentPrice(subscriptionId: string): Promise<string | null> {
  try {
    const p = (await stripe().subscriptions.retrieve(subscriptionId)).items.data[0].price;
    return money((p.unit_amount ?? 0) / 100, p.currency);
  } catch {
    return null;
  }
}

export async function startCheckout(ctx: OrgCtx, input: { plan: string; currency: Currency; interval: Interval }): Promise<string> {
  assertAdmin(ctx);
  if (!billingReady()) throw new UserError("Payments are not set up yet.", 503, "not_connected");
  if (!PAID_PLAN_IDS.includes(input.plan as PlanId)) throw new UserError("Choose a plan.");
  if (input.interval === "year" && !plans.annualBillingEnabled) throw new UserError("Annual billing is not available yet.");
  if (input.currency === "gbp" && !plans.gbpOptionEnabled) throw new UserError("Paying in pounds is not available yet.");
  const [sub] = await db()`select * from subscriptions where organisation_id = ${ctx.organisationId}`;
  if (sub && ["trialing", "active", "past_due", "unpaid"].includes(sub.status)) return openPortal(ctx);
  let customer = sub?.stripe_customer_id as string | null;
  if (!customer) {
    const c = await stripe().customers.create(
      { email: ctx.organisation.billing_email ?? undefined, name: ctx.organisation.name, metadata: { organisation_id: ctx.organisationId } },
      { idempotencyKey: `customer:${ctx.organisationId}` },
    );
    customer = c.id;
    await db()`insert into subscriptions (organisation_id, stripe_customer_id) values (${ctx.organisationId}, ${customer}) on conflict (organisation_id) do update set stripe_customer_id = excluded.stripe_customer_id`;
  }
  // A trial always turns into Starter. The bigger plans start, and are paid for, straight away.
  const trial = input.plan === TRIAL_PLAN && input.interval === "month" ? await trialAvailable(ctx) : { ok: false };
  const price = money(planPrice(input.plan as PlanId, input.currency, input.interval), input.currency);
  const per = input.interval === "year" ? "year" : "month";
  const message = trial.ok ? trialTerms(input.currency) : `You pay ${price} plus any VAT or sales tax today, then every ${per}. Cancel any time.`;
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer,
    line_items: [{ price: await priceId(input.plan, input.currency, input.interval), quantity: 1 }],
    payment_method_collection: plans.trialRequiresCard ? "always" : "if_required",
    subscription_data: {
      metadata: { organisation_id: ctx.organisationId },
      ...(trial.ok ? { trial_period_days: plans.trialDays, trial_settings: { end_behavior: { missing_payment_method: "cancel" as const } } } : {}),
    },
    automatic_tax: { enabled: true },
    billing_address_collection: "required",
    customer_update: { address: "auto", name: "auto" },
    tax_id_collection: { enabled: true },
    custom_text: { submit: { message } },
    branding_settings: { display_name: "Alugence AI Visibility", button_color: brand.indigo, background_color: brand.paper, border_style: "rounded" },
    success_url: appUrl(`/o/${ctx.organisationId}/billing?started=1&session={CHECKOUT_SESSION_ID}`),
    cancel_url: appUrl(`/o/${ctx.organisationId}/billing?cancelled=1`),
  });
  await audit(ctx, "billing.checkout_started", input.plan);
  if (!session.url) throw new UserError("Stripe did not return a payment page. Please try again.");
  return session.url;
}

/** One click to leave, and one to change your mind. Access carries on to the end of the trial or the month already paid for. */
export async function setLeaving(ctx: OrgCtx, leaving: boolean): Promise<void> {
  assertAdmin(ctx);
  const [sub] = await db()`select stripe_subscription_id, status from subscriptions where organisation_id = ${ctx.organisationId}`;
  if (!sub?.stripe_subscription_id || sub.status === "canceled") throw new UserError("There is no plan to cancel.");
  await stripe().subscriptions.update(sub.stripe_subscription_id, { cancel_at_period_end: leaving });
  await syncSubscription(sub.stripe_subscription_id);
  await audit(ctx, leaving ? "billing.cancelled" : "billing.kept");
  const [now] = await db()`select status, plan, trial_ends_at, current_period_end from subscriptions where organisation_id = ${ctx.organisationId}`;
  const to = ctx.organisation.billing_email;
  if (!leaving || !to) return;
  const until = date(now.current_period_end);
  await sendEmail({
    to,
    template: "cancelled",
    organisationId: ctx.organisationId,
    dedupeKey: `cancelled:${sub.stripe_subscription_id}:${new Date().toISOString().slice(0, 10)}`,
    subject: now.status === "trialing" ? "Your free trial is cancelled" : "Your plan is cancelled",
    content: {
      heading: now.status === "trialing" ? "Your free trial is cancelled" : "Your plan is cancelled",
      intro:
        now.status === "trialing"
          ? `We will not take any payment. You can keep using everything until <strong>${until}</strong>.`
          : `We will not take any more payments. You can keep using everything until <strong>${until}</strong>.`,
      body: p(AFTER_CANCEL),
      button: { label: "Go to billing", url: appUrl(`/o/${ctx.organisationId}/billing`) },
    },
  });
}
export const AFTER_CANCEL = `After that you can still open your free snapshot, billing and settings, download your data and delete your account. We keep your data for ${plans.retentionDaysAfterCancel} days in case you come back, then delete it.`;

export async function openPortal(ctx: OrgCtx, flow?: "update"): Promise<string> {
  assertAdmin(ctx);
  const [sub] = await db()`select stripe_customer_id, stripe_subscription_id from subscriptions where organisation_id = ${ctx.organisationId}`;
  if (!sub?.stripe_customer_id) throw new UserError("There is no billing account yet. Start a trial first.");
  const back = appUrl(`/o/${ctx.organisationId}/billing`);
  const id = sub.stripe_subscription_id as string | null;
  const session = await stripe().billingPortal.sessions.create({
    customer: sub.stripe_customer_id,
    return_url: back,
    ...(id && flow === "update" ? { flow_data: { type: "subscription_update" as const, subscription_update: { subscription: id } } } : {}),
  });
  return session.url;
}

// ---------- webhooks ----------
const at = (s: number | null | undefined): Date | null => (s ? new Date(s * 1000) : null);
const idOf = (v: unknown): string | null => (typeof v === "string" ? v : ((v as { id?: string } | null)?.id ?? null));

function subscriptionIdFrom(event: Stripe.Event): string | null {
  const o = event.data.object as unknown as Row;
  if (event.type.startsWith("customer.subscription.")) return o.id;
  if (event.type === "checkout.session.completed") return idOf(o.subscription);
  if (event.type.startsWith("invoice.")) return idOf(o.parent?.subscription_details?.subscription);
  return null;
}

/**
 * Handles one verified event. Repeats are ignored. Order does not matter, because the current state is
 * always read back from Stripe instead of being taken from the event.
 */
export async function handleStripeEvent(event: Stripe.Event): Promise<"duplicate" | "ignored" | "updated"> {
  const [seen] = await db()`insert into stripe_events (id, type, created_at) values (${event.id}, ${event.type}, ${at(event.created)})
    on conflict (id) do update set received_at = stripe_events.received_at returning processed_at`;
  if (seen.processed_at) return "duplicate";
  const id = subscriptionIdFrom(event);
  const outcome = id ? await syncSubscription(id, at(event.created) as Date) : "ignored";
  await db()`update stripe_events set processed_at = now(), outcome = ${outcome} where id = ${event.id}`;
  return outcome;
}

export async function syncSubscription(subscriptionId: string, eventAt = new Date()): Promise<"ignored" | "updated"> {
  const { outcome, failed } = await asService(async (tx): Promise<{ outcome: "ignored" | "updated"; failed?: string }> => {
    await lock(tx, `subscription:${subscriptionId}`);
    const s = await stripe().subscriptions.retrieve(subscriptionId, { expand: ["default_payment_method"] });
    const customer = idOf(s.customer);
    const [row] = await tx`select * from subscriptions where stripe_customer_id = ${customer} or organisation_id::text = ${s.metadata?.organisation_id ?? ""} for update`;
    if (!row) {
      log("error", "stripe.unknown_customer", { subscription: subscriptionId });
      return { outcome: "ignored" };
    }
    // An older, finished subscription must not overwrite the one that replaced it.
    if (row.stripe_subscription_id && row.stripe_subscription_id !== s.id && ["canceled", "incomplete_expired"].includes(s.status)) return { outcome: "ignored" };
    const item = s.items.data[0];
    const planId = planFromLookup(item?.price.lookup_key);
    if (!planId || !PAID_PLAN_IDS.includes(planId as PlanId)) throw new Error(`Subscription ${s.id} has a price this app does not know`);
    const orgId = row.organisation_id as string;

    if (s.status === "trialing" && !row.stripe_subscription_id) {
      const refusal = await claimTrial(tx, orgId, s);
      if (refusal) {
        await tx`update organisations set onboarding = onboarding || ${tx.json({ trial_block: refusal })} where id = ${orgId}`;
        await stripe().subscriptions.cancel(s.id);
        await tx`update subscriptions set stripe_customer_id = ${customer}, status = 'none', updated_at = now() where organisation_id = ${orgId}`;
        return { outcome: "updated" };
      }
    }
    const status = s.status === "incomplete_expired" ? "canceled" : s.status;
    await tx`update subscriptions set stripe_customer_id = ${customer}, stripe_subscription_id = ${s.id}, plan = ${planId}, status = ${status},
      trial_ends_at = ${at(s.trial_end)}, current_period_start = ${at(item.current_period_start)}, current_period_end = ${at(item.current_period_end)},
      cancel_at_period_end = ${s.cancel_at_period_end || Boolean(s.cancel_at)},
      past_due_since = case when ${status} in ('past_due','unpaid') then coalesce(past_due_since, ${eventAt}) end,
      cancelled_at = case when ${status} = 'canceled' then coalesce(${at(s.ended_at ?? s.canceled_at)}, now()) end,
      last_event_at = greatest(last_event_at, ${eventAt}), updated_at = now()
      where organisation_id = ${orgId}`;
    if (row.status !== status || row.plan !== planId)
      await tx`insert into audit_log (organisation_id, actor, action, target, detail) values (${orgId}, 'stripe', 'billing.status', ${status}, ${tx.json({ plan: planId, from: row.status })})`;
    return { outcome: "updated", failed: ["past_due", "unpaid"].includes(status) && !["past_due", "unpaid"].includes(row.status) ? orgId : undefined };
  });
  if (failed) await emailFailedPayment(failed, eventAt);
  return outcome;
}
async function emailFailedPayment(organisationId: string, at: Date): Promise<void> {
  const [o] = await db()`select o.billing_email, s.stripe_subscription_id, s.plan from organisations o join subscriptions s on s.organisation_id = o.id where o.id = ${organisationId}`;
  if (!o?.billing_email) return;
  await sendEmail({
    to: o.billing_email,
    template: "payment_failed",
    organisationId,
    dedupeKey: `payment-failed:${o.stripe_subscription_id}:${at.toISOString().slice(0, 10)}`,
    subject: "Your payment did not go through",
    content: {
      heading: "Your payment did not go through",
      intro: `Your bank refused the payment for the ${plan(o.plan).name} plan. We will try again. If you update your card within ${plans.graceTrackingDays} days, nothing stops.`,
      body: p(`After ${plans.graceTrackingDays} days we pause daily tracking. After ${plans.graceDays} days your account becomes read-only until a payment goes through.`),
      button: { label: "Update your card", url: appUrl(`/o/${organisationId}/billing`) },
    },
  });
}

async function claimTrial(tx: Parameters<Parameters<typeof asService>[0]>[0], orgId: string, s: Stripe.Subscription): Promise<string | null> {
  const projects = await tx`select domain from projects where organisation_id = ${orgId}`;
  const pm = s.default_payment_method;
  const print = pm && typeof pm === "object" ? pm.card?.fingerprint : null;
  const claims = [...projects.map((p) => ["domain", domainOf(p.domain)]), ["card", print]].filter((c): c is [string, string] => Boolean(c[1]));
  for (const [kind, value] of claims) {
    await tx`insert into trial_claims (kind, value, organisation_id) values (${kind}, ${value}, ${orgId}) on conflict do nothing`;
    const [owner] = await tx`select organisation_id from trial_claims where kind = ${kind} and value = ${value}`;
    if (owner.organisation_id !== orgId) return kind === "card" ? "This card has already been used for a free trial." : "This website has already had a free trial.";
  }
  return null;
}

// ---------- scheduled ----------
export async function sendTrialReminders(): Promise<number> {
  const due = await db()`select s.*, o.billing_email, o.name from subscriptions s join organisations o on o.id = s.organisation_id
    where s.status = 'trialing' and not s.cancel_at_period_end and s.trial_reminder_sent_at is null and o.billing_email is not null
      and s.trial_ends_at between now() and now() + make_interval(days => ${plans.trialReminderDaysBefore})`;
  for (const s of due) {
    let price = "";
    try {
      const live = await stripe().subscriptions.retrieve(s.stripe_subscription_id);
      const p = live.items.data[0].price;
      price = money((p.unit_amount ?? 0) / 100, p.currency);
    } catch {
      price = money(plan(s.plan).priceUsd, "usd");
    }
    const when = date(s.trial_ends_at);
    const result = await sendEmail({
      to: s.billing_email,
      template: "trial_reminder",
      organisationId: s.organisation_id,
      dedupeKey: `trial-reminder:${s.stripe_subscription_id}`,
      subject: `Your free trial ends on ${when}`,
      content: {
        heading: `Your free trial ends on ${when}`,
        intro: `If you stay, we take <strong>${price}</strong> plus any VAT or sales tax on ${when} for the ${plan(s.plan).name} plan, then every month. If you would rather not, cancel before then and you pay nothing. It takes one click.`,
        button: { label: "Manage or cancel", url: appUrl(`/o/${s.organisation_id}/billing`) },
      },
    });
    if (result !== "failed") await db()`update subscriptions set trial_reminder_sent_at = now() where organisation_id = ${s.organisation_id}`;
  }
  return due.length;
}

/** Cancels the plan, then deletes the workspace and everything in it. Shared answers hold no customer data and stay. */
export async function deleteOrganisation(ctx: OrgCtx, typedName: string): Promise<void> {
  if (ctx.role !== "owner") throw new UserError("Only an owner can delete a workspace.", 403, "forbidden");
  if (typedName.trim() !== ctx.organisation.name) throw new UserError("Type the workspace name exactly to confirm.");
  const [sub] = await db()`select stripe_subscription_id, status from subscriptions where organisation_id = ${ctx.organisationId}`;
  if (sub?.stripe_subscription_id && sub.status !== "canceled") await stripe().subscriptions.cancel(sub.stripe_subscription_id);
  await db()`delete from organisations where id = ${ctx.organisationId}`;
  log("info", "workspace.deleted", { organisation: ctx.organisationId });
}
export const stripeWebhookSecret = () => env("STRIPE_WEBHOOK_SECRET");
