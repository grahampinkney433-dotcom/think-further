import type { IncomingMessage, ServerResponse } from "node:http";
import Stripe from "stripe";
import plans from "../../config/plans.json";

type Obj = Record<string, any>;
export const WEBHOOK_SECRET = "whsec_local";
const state = { customers: new Map<string, Obj>(), sessions: new Map<string, Obj>(), subs: new Map<string, Obj>(), pms: new Map<string, Obj>() };
let n = 0;
const id = (p: string) => `${p}_mock${Date.now().toString(36)}${n++}`;
const now = () => Math.floor(Date.now() / 1000);
const DAY = 86400;

const priceFor = (lookup: string): Obj => {
  const [planId, currency, interval] = lookup.split("_");
  const p = (plans.plans as Obj)[planId];
  const amount = (currency === "gbp" ? p.priceGbp : p.priceUsd) * 100 * (interval === "year" ? plans.annualMonthsCharged : 1);
  return { id: `price_${lookup}`, object: "price", active: true, lookup_key: lookup, currency, unit_amount: amount, recurring: { interval }, product: `prod_${planId}` };
};
const list = (data: Obj[]) => ({ object: "list", data, has_more: false, url: "/" });

function parseForm(body: string): Obj {
  const out: Obj = {};
  for (const [k, v] of new URLSearchParams(body)) {
    const path = k.replace(/\]/g, "").split("[");
    let at = out;
    path.slice(0, -1).forEach((part) => {
      at[part] ??= {};
      at = at[part];
    });
    at[path[path.length - 1]] = v;
  }
  return out;
}

/** Sends a signed webhook to the app. Exported so tests can replay, reorder and forge events. */
export async function sendWebhook(type: string, object: Obj, opts: { id?: string; created?: number; secret?: string; appUrl?: string } = {}): Promise<Response> {
  const payload = JSON.stringify({ id: opts.id ?? id("evt"), object: "event", type, created: opts.created ?? now(), api_version: "2026-12-16.endive", data: { object } });
  const signature = await Stripe.webhooks.generateTestHeaderStringAsync({ payload, secret: opts.secret ?? WEBHOOK_SECRET });
  return fetch(`${opts.appUrl ?? process.env.APP_URL ?? "http://localhost:3000"}/api/webhooks/stripe`, {
    method: "POST",
    body: payload,
    headers: { "stripe-signature": signature, "content-type": "application/json" },
  });
}

export function subscriptionObject(input: { customer: string; lookup: string; metadata?: Obj; trialDays?: number; fingerprint?: string; id?: string }): Obj {
  const pm = { id: id("pm"), object: "payment_method", type: "card", card: { fingerprint: input.fingerprint ?? id("fp"), brand: "visa", last4: "4242" } };
  state.pms.set(pm.id, pm);
  const start = now();
  const end = start + (input.trialDays ? input.trialDays * DAY : 30 * DAY);
  const sub = {
    id: input.id ?? id("sub"),
    object: "subscription",
    customer: input.customer,
    status: input.trialDays ? "trialing" : "active",
    metadata: input.metadata ?? {},
    trial_end: input.trialDays ? end : null,
    cancel_at_period_end: false,
    cancel_at: null,
    canceled_at: null,
    ended_at: null,
    default_payment_method: pm.id,
    items: list([{ id: id("si"), object: "subscription_item", current_period_start: start, current_period_end: end, price: priceFor(input.lookup) }]),
  };
  state.subs.set(sub.id, sub);
  return sub;
}
/** Moves a subscription to a new state the way time or a failed card would, and tells the app. */
export async function moveSubscription(subId: string, to: "active" | "past_due" | "unpaid" | "canceled", opts: { appUrl?: string } = {}): Promise<Obj> {
  const sub = state.subs.get(subId);
  if (!sub) throw new Error(`No subscription ${subId}`);
  sub.status = to;
  if (to === "active") {
    sub.trial_end = Math.min(sub.trial_end ?? now(), now());
    sub.items.data[0].current_period_start = now();
    sub.items.data[0].current_period_end = now() + 30 * DAY;
  }
  if (to === "canceled") sub.canceled_at = sub.ended_at = now();
  const type = to === "past_due" ? "invoice.payment_failed" : to === "canceled" ? "customer.subscription.deleted" : to === "active" ? "invoice.paid" : "customer.subscription.updated";
  const object = type.startsWith("invoice.") ? { id: id("in"), object: "invoice", customer: sub.customer, parent: { subscription_details: { subscription: sub.id } } } : sub;
  await sendWebhook(type, object, opts);
  return sub;
}
export const subscriptionsOf = (customer: string): Obj[] => [...state.subs.values()].filter((s) => s.customer === customer);
export const allSubscriptions = (): Obj[] => [...state.subs.values()];

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:16px/1.6 sans-serif;max-width:34rem;margin:2rem auto;padding:0 1rem"><h1>${title}</h1><p><strong>This stands in for Stripe's own card page on a developer's machine.</strong> No money moves.</p>${body}`;

export async function handleStripe(req: IncomingMessage, res: ServerResponse, url: URL, body: string, self: string): Promise<boolean> {
  const send = (status: number, o: unknown) => {
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(o));
    return true;
  };
  const html = (h: string) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(h);
    return true;
  };
  const go = (to: string) => {
    res.writeHead(303, { location: to }).end();
    return true;
  };
  const form = parseForm(body);
  const path = url.pathname;
  const last = path.split("/").pop() as string;
  const post = req.method === "POST";

  if (path === "/v1/prices") return send(200, list([...url.searchParams.entries()].filter(([k]) => k.startsWith("lookup_keys")).map(([, v]) => priceFor(v))));
  if (path === "/v1/customers" && post) {
    const c = { id: id("cus"), object: "customer", ...form };
    state.customers.set(c.id, c);
    return send(200, c);
  }
  if (path === "/v1/checkout/sessions" && post) {
    const s: Obj = { id: id("cs"), object: "checkout.session", status: "open", customer: form.customer, success_url: form.success_url, cancel_url: form.cancel_url, form };
    s.url = `${self}/stripe/checkout/${s.id}`;
    state.sessions.set(s.id, s);
    return send(200, s);
  }
  if (path.startsWith("/v1/subscriptions/")) {
    const sub = state.subs.get(last);
    if (!sub) return send(404, { error: { type: "invalid_request_error", code: "resource_missing", message: "No such subscription" } });
    if (req.method === "DELETE") {
      sub.status = "canceled";
      sub.canceled_at = sub.ended_at = now();
    } else if (post) {
      if (form.cancel_at_period_end) sub.cancel_at_period_end = form.cancel_at_period_end === "true";
      if (form.items) sub.items.data[0].price = priceFor(String(form.items[0].price).replace("price_", ""));
    }
    const expand = url.search.includes("default_payment_method") || body.includes("default_payment_method");
    return send(200, expand ? { ...sub, default_payment_method: state.pms.get(sub.default_payment_method) } : sub);
  }
  if (path === "/v1/billing_portal/sessions" && post)
    return send(200, { id: id("bps"), object: "billing_portal.session", url: `${self}/stripe/portal/${form.customer}?return=${encodeURIComponent(form.return_url)}` });
  if (path.startsWith("/stripe/checkout/")) {
    const s = state.sessions.get(last);
    if (!s) return send(404, {});
    const lookup = String(s.form.line_items[0].price).replace("price_", "");
    if (!post)
      return html(
        page(
          "Test checkout",
          `<p>Plan: ${lookup}. Trial days: ${s.form.subscription_data?.trial_period_days ?? 0}</p><p id="terms">${s.form.custom_text?.submit?.message ?? ""}</p><form method="post"><label>Card <input name="card" value="card-${s.customer}"></label><button>Start</button></form>`,
        ),
      );
    const sub = subscriptionObject({
      customer: s.customer,
      lookup,
      metadata: s.form.subscription_data?.metadata,
      trialDays: Number(s.form.subscription_data?.trial_period_days ?? 0),
      fingerprint: String(form.card),
    });
    s.status = "complete";
    await sendWebhook("customer.subscription.created", sub);
    await sendWebhook("checkout.session.completed", { id: s.id, object: "checkout.session", mode: "subscription", customer: s.customer, subscription: sub.id });
    return go(s.success_url.replace("{CHECKOUT_SESSION_ID}", s.id));
  }
  if (path.startsWith("/stripe/portal/")) {
    const sub = subscriptionsOf(last)[0];
    if (!post) return html(page("Test billing portal", `<p>Status: ${sub?.status}</p><form method="post"><button>Cancel plan</button></form><a href="${url.searchParams.get("return")}">Back</a>`));
    sub.cancel_at_period_end = true;
    await sendWebhook("customer.subscription.updated", sub);
    return go(url.searchParams.get("return") ?? "/");
  }
  return false;
}
