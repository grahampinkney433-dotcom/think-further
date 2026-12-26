import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/lib/db";
import { deleteOrganisation, handleStripeEvent, sendTrialReminders, setLeaving, startCheckout, trialAvailable } from "@/services/billing";
import { orgContext } from "@/services/context";
import { sent, startMocks } from "../mocks/server";
import { moveSubscription, subscriptionObject } from "../mocks/stripe";
import { makeTenant, type Tenant } from "./helpers";

let mocks: { url: string; close: () => void };
let n = 0;
const event = (type: string, object: unknown, created = Date.now() / 1000, id = `evt_test_${n++}`) => ({ id, type, created: Math.floor(created), data: { object } }) as never;
const sub = async (t: Tenant) => (await db()`select * from subscriptions where organisation_id = ${t.orgId}`)[0];
const level = async (t: Tenant) => (await orgContext(t.userId, t.orgId)).access;

async function fresh(name: string, opts: { domain?: string; card?: string } = {}) {
  const t = await makeTenant(name, { status: "none", domain: opts.domain });
  const url = await startCheckout(t.ctx, { plan: "starter", currency: "gbp", interval: "month" });
  const { stripe_customer_id: customer } = await sub(t);
  const page = await (await fetch(url)).text();
  return { t, customer, page };
}
beforeAll(async () => {
  mocks = await startMocks(4702, 4762);
  Object.assign(process.env, { MOCK_BASE_URL: mocks.url, STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_local", RESEND_API_KEY: "test", APP_URL: "http://localhost:9" });
});
afterAll(async () => {
  mocks.close();
  await closeDb();
});

describe("billing", () => {
  it("goes from trial to paid to failed to read-only to cancelled", async () => {
    const { t, customer, page } = await fresh("Lifecycle Co");
    expect(page).toContain("Trial days: 7");
    expect(page).toMatch(/pay nothing today\. On \d+ \w+ \d{4} it becomes the Starter plan and we take £8 plus any VAT or sales tax/);
    const s = subscriptionObject({ customer, lookup: "starter_gbp_month", trialDays: 7, metadata: { organisation_id: t.orgId } });
    await handleStripeEvent(event("customer.subscription.created", s));
    expect(await level(t)).toMatchObject({ level: "full", planId: "trial" });

    await moveSubscription(s.id, "active").catch(() => {});
    await handleStripeEvent(event("invoice.paid", { parent: { subscription_details: { subscription: s.id } } }));
    expect(await level(t)).toMatchObject({ level: "full", planId: "starter" });

    await db()`update organisations set billing_email = 'owner@lifecycle.example' where id = ${t.orgId}`;
    s.status = "past_due";
    await handleStripeEvent(event("invoice.payment_failed", { parent: { subscription_details: { subscription: s.id } } }));
    await handleStripeEvent(event("invoice.payment_failed", { parent: { subscription_details: { subscription: s.id } } }));
    expect(sent.filter((m) => m.to[0] === "owner@lifecycle.example" && /did not go through/.test(m.subject))).toHaveLength(1);
    expect((await level(t)).reason).toMatch(/payment failed/);
    expect((await level(t)).level).toBe("full");
    await db()`update subscriptions set past_due_since = now() - interval '4 days' where organisation_id = ${t.orgId}`;
    expect((await level(t)).level).toBe("paused");
    // Stripe retrying the card must not restart the grace period.
    await handleStripeEvent(event("invoice.payment_failed", { parent: { subscription_details: { subscription: s.id } } }));
    expect((await level(t)).level).toBe("paused");
    await db()`update subscriptions set past_due_since = now() - interval '8 days' where organisation_id = ${t.orgId}`;
    expect((await level(t)).level).toBe("read_only");

    s.status = "canceled";
    s.canceled_at = s.ended_at = Math.floor(Date.now() / 1000);
    await handleStripeEvent(event("customer.subscription.deleted", s));
    expect((await level(t)).level).toBe("locked");
    expect((await sub(t)).cancelled_at).not.toBeNull();
  });

  it("ignores repeats and survives events in the wrong order", async () => {
    const { t, customer } = await fresh("Order Co");
    const s = subscriptionObject({ customer, lookup: "growth_usd_month", trialDays: 7, metadata: { organisation_id: t.orgId } });
    s.status = "active";
    const first = event("customer.subscription.updated", s);
    expect(await handleStripeEvent(first)).toBe("updated");
    expect(await handleStripeEvent(first)).toBe("duplicate");
    // The "created" event arrives late and still says trialing. Stripe's current state wins.
    await handleStripeEvent(event("customer.subscription.created", { ...s, status: "trialing" }, Date.now() / 1000 - 600));
    expect(await sub(t)).toMatchObject({ status: "active", plan: "growth" });
  });

  it("allows one trial per website and per card", async () => {
    const one = await fresh("First Co", { domain: "shared.example" });
    const s = subscriptionObject({ customer: one.customer, lookup: "starter_usd_month", trialDays: 7, fingerprint: "card-A", metadata: { organisation_id: one.t.orgId } });
    await handleStripeEvent(event("customer.subscription.created", s));

    const second = await makeTenant("Second Co", { status: "none", domain: "www.shared.example" });
    expect((await trialAvailable(second.ctx)).reason).toMatch(/website has already had/);
    const url = await startCheckout(second.ctx, { plan: "starter", currency: "usd", interval: "month" });
    expect(await (await fetch(url)).text()).toContain("Trial days: 0");

    const third = await fresh("Third Co");
    const again = subscriptionObject({ customer: third.customer, lookup: "starter_usd_month", trialDays: 7, fingerprint: "card-A", metadata: { organisation_id: third.t.orgId } });
    await handleStripeEvent(event("customer.subscription.created", again));
    expect(again.status).toBe("canceled");
    expect((await level(third.t)).level).toBe("locked");
    expect((await trialAvailable(third.t.ctx)).reason).toMatch(/card has already been used/);
  });

  it("reminds once, with the date and the amount, two days before the first charge", async () => {
    const { t, customer } = await fresh("Reminder Co");
    await db()`update organisations set billing_email = 'owner@reminder.example' where id = ${t.orgId}`;
    const s = subscriptionObject({ customer, lookup: "starter_gbp_month", trialDays: 7, metadata: { organisation_id: t.orgId } });
    await handleStripeEvent(event("customer.subscription.created", s));
    await sendTrialReminders();
    expect(sent.filter((m) => m.to[0] === "owner@reminder.example")).toHaveLength(0);
    await db()`update subscriptions set trial_ends_at = now() + interval '40 hours' where organisation_id = ${t.orgId}`;
    await sendTrialReminders();
    await sendTrialReminders();
    const mail = sent.filter((m) => m.to[0] === "owner@reminder.example");
    expect(mail).toHaveLength(1);
    expect(mail[0].html).toContain("£8");
  });

  it("cancels in one click, keeps access to the end of the trial, and can be undone", async () => {
    const { t, customer } = await fresh("Leaving Co");
    await db()`update organisations set billing_email = 'owner@leaving.example' where id = ${t.orgId}`;
    const ctx = await orgContext(t.userId, t.orgId);
    await expect(setLeaving(ctx, true)).rejects.toThrow(/no plan/);
    const s = subscriptionObject({ customer, lookup: "starter_usd_month", trialDays: 7, metadata: { organisation_id: t.orgId } });
    await handleStripeEvent(event("customer.subscription.created", s));
    await expect(setLeaving({ ...ctx, role: "editor" }, true)).rejects.toThrow(/owner or admin/);
    await setLeaving(ctx, true);
    expect(await sub(t)).toMatchObject({ status: "trialing", cancel_at_period_end: true });
    expect((await level(t)).level).toBe("full");
    expect(sent.find((m) => m.to[0] === "owner@leaving.example")?.html).toMatch(/will not take any payment/);
    await db()`update subscriptions set trial_ends_at = now() + interval '40 hours' where organisation_id = ${t.orgId}`;
    await sendTrialReminders();
    expect(sent.some((m) => m.to[0] === "owner@leaving.example" && /trial ends on/.test(m.subject))).toBe(false);
    await setLeaving(ctx, false);
    expect((await sub(t)).cancel_at_period_end).toBe(false);
    // Stripe ends it when the trial runs out.
    s.status = "canceled";
    s.canceled_at = s.ended_at = Math.floor(Date.now() / 1000);
    await handleStripeEvent(event("customer.subscription.deleted", s));
    expect((await level(t)).level).toBe("locked");
  });

  it("gives a trial on Starter only, and says what a bigger plan costs today", async () => {
    const t = await makeTenant("Bigger Co", { status: "none" });
    const page = await (await fetch(await startCheckout(t.ctx, { plan: "growth", currency: "usd", interval: "month" }))).text();
    expect(page).toContain("Trial days: 0");
    expect(page).toContain("You pay $39");
  });

  it("deletes a workspace and stops its subscription", async () => {
    const { t, customer } = await fresh("Leaver Co");
    const s = subscriptionObject({ customer, lookup: "starter_gbp_month", trialDays: 7, metadata: { organisation_id: t.orgId } });
    await handleStripeEvent(event("customer.subscription.created", s));
    await expect(deleteOrganisation(t.ctx, "wrong")).rejects.toThrow(/exactly/);
    await deleteOrganisation(t.ctx, "Leaver Co");
    expect(s.status).toBe("canceled");
    expect(await db()`select 1 from projects where organisation_id = ${t.orgId}`).toHaveLength(0);
  });

  it("only lets owners and admins buy", async () => {
    const t = await makeTenant("Editor Co", { status: "none" });
    await expect(startCheckout({ ...t.ctx, role: "editor" }, { plan: "starter", currency: "usd", interval: "month" })).rejects.toThrow(/owner or admin/);
  });
});
