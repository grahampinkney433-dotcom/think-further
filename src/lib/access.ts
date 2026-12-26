import { type Plan, type PlanId, plan, plans } from "./config";

export type SubscriptionState = {
  plan: string;
  status: string;
  trial_ends_at: Date | string | null;
  current_period_start: Date | string | null;
  current_period_end: Date | string | null;
  past_due_since: Date | string | null;
  cancel_at_period_end?: boolean;
  cancelled_at?: Date | string | null;
};
export type AccessLevel = "full" | "paused" | "read_only" | "locked";
export type Access = { level: AccessLevel; planId: PlanId; plan: Plan; reason: string | null; periodStart: string };

const DAY = 86_400_000;
const ms = (v: Date | string | null | undefined): number | null => (v ? new Date(v).getTime() : null);
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * The paywall. Decided only from what Stripe's webhooks have stored.
 * full: everything. paused: use the app, but tracking has stopped. read_only: look, do not change.
 * locked: snapshot, billing, settings, export and account deletion only.
 */
export function accessFor(sub: SubscriptionState | null, now = Date.now(), isDemo = false): Access {
  const monthStart = `${isoDay(now).slice(0, 7)}-01`;
  if (isDemo) return { level: "read_only", planId: "agency", plan: plan("agency"), reason: "This is the demo workspace. Its data is made up and cannot be changed.", periodStart: monthStart };
  const paidPlan = (sub && sub.plan in plans.plans ? sub.plan : "starter") as PlanId;
  const make = (level: AccessLevel, planId: PlanId, reason: string | null): Access => {
    const start = ms(sub?.current_period_start);
    return { level, planId, plan: plan(planId), reason, periodStart: start ? isoDay(start) : monthStart };
  };
  if (!sub) return make("locked", "trial", "Start your free trial to use the app.");
  switch (sub.status) {
    case "trialing": {
      const ends = ms(sub.trial_ends_at);
      // A day's slack covers a late webhook at the moment the trial converts.
      return ends !== null && now < ends + DAY ? make("full", "trial", null) : make("read_only", "trial", "Your trial has ended and we have not had confirmation of payment.");
    }
    case "active":
      return make("full", paidPlan, null);
    case "past_due": {
      const days = (now - (ms(sub.past_due_since) ?? now)) / DAY;
      if (days < plans.graceTrackingDays) return make("full", paidPlan, "Your last payment failed. Update your card to avoid a break in tracking.");
      if (days < plans.graceDays) return make("paused", paidPlan, "Tracking has stopped because your last payment failed. Update your card to restart it.");
      return make("read_only", paidPlan, "Your account is read-only because your last payment failed. Update your card to restore it.");
    }
    case "unpaid":
      return make("read_only", paidPlan, "Your account is read-only because your last payment failed. Update your card to restore it.");
    case "canceled":
      return make(
        "locked",
        paidPlan,
        "Your trial or plan has ended. Choose a plan to pick up where you left off. You can still open your free snapshot, billing and settings, download your data, or delete your account.",
      );
    default:
      return make("locked", "trial", "Start your free trial to use the app.");
  }
}

export const canTrack = (a: Access) => a.level === "full";
export const canWrite = (a: Access) => a.level === "full" || a.level === "paused";
export const canRead = (a: Access) => a.level !== "locked";
