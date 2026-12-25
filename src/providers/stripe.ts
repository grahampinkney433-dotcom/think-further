import Stripe from "stripe";
import { env, isProduction, optional } from "@/lib/env";
import { UserError } from "@/lib/errors";

let client: Stripe | undefined;
/** Live keys are refused unless someone has deliberately turned live payments on. */
export function stripe(): Stripe {
  if (client) return client;
  const key = env("STRIPE_SECRET_KEY");
  if (/^[rs]k_live_/.test(key) && optional("STRIPE_LIVE_ALLOWED") !== "true") throw new Error("A live Stripe key is set but STRIPE_LIVE_ALLOWED is not true");
  const mock = !isProduction() && optional("MOCK_BASE_URL");
  const u = mock ? new URL(mock) : null;
  client = new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: "Alugence AI Visibility" }, ...(u ? { host: u.hostname, port: u.port, protocol: "http" as const } : {}) });
  return client;
}

export type Currency = "usd" | "gbp";
export type Interval = "month" | "year";
export const lookupKey = (plan: string, currency: Currency, interval: Interval): string => `${plan}_${currency}_${interval}`;
export const planFromLookup = (key: string | null | undefined): string | null => key?.split("_")[0] ?? null;

const cache = new Map<string, string>();
export async function priceId(plan: string, currency: Currency, interval: Interval): Promise<string> {
  const key = lookupKey(plan, currency, interval);
  const hit = cache.get(key);
  if (hit) return hit;
  const { data } = await stripe().prices.list({ lookup_keys: [key], active: true, limit: 1 });
  if (!data[0]) throw new UserError("That plan is not available yet. Please try again later.", 503, "not_connected");
  cache.set(key, data[0].id);
  return data[0].id;
}
