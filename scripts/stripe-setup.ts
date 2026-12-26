/** Creates the products, prices and billing portal from config/plans.json. Safe to run again. Test keys only, unless STRIPE_LIVE_ALLOWED is true. */
import { PAID_PLAN_IDS, plan, plans } from "../src/lib/config";
import { appUrl } from "../src/lib/env";
import { type Currency, type Interval, lookupKey, stripe } from "../src/providers/stripe";

const s = stripe();
const currencies: Currency[] = plans.gbpOptionEnabled ? ["usd", "gbp"] : ["usd"];
const intervals: Interval[] = plans.annualBillingEnabled ? ["month", "year"] : ["month"];
const portal: { product: string; prices: string[] }[] = [];
for (const id of PAID_PLAN_IDS) {
  const p = plan(id);
  const productId = `alugence_${id}`;
  const details = { name: `Alugence AI Visibility: ${p.name}`, description: `${p.prompts} prompts checked daily on 4 AI engines`, tax_code: "txcd_10103001" };
  const product = await s.products
    .retrieve(productId)
    .then(() => s.products.update(productId, details))
    .catch(() => s.products.create({ id: productId, ...details }));
  const prices: string[] = [];
  for (const currency of currencies)
    for (const interval of intervals) {
      const key = lookupKey(id, currency, interval);
      const amount = Math.round((currency === "gbp" ? p.priceGbp : p.priceUsd) * 100 * (interval === "year" ? plans.annualMonthsCharged : 1));
      const { data } = await s.prices.list({ lookup_keys: [key], active: true });
      const price =
        data[0]?.unit_amount === amount
          ? data[0]
          : await s.prices.create({ product: product.id, currency, unit_amount: amount, recurring: { interval }, lookup_key: key, transfer_lookup_key: true, tax_behavior: "exclusive" });
      prices.push(price.id);
      console.log(`${key}: ${price.id}`);
    }
  portal.push({ product: product.id, prices });
}
const settings = {
  business_profile: { headline: "Manage your Alugence AI Visibility plan", privacy_policy_url: appUrl("/legal/privacy"), terms_of_service_url: appUrl("/legal/terms") },
  features: {
    customer_update: { enabled: true, allowed_updates: ["email", "address", "tax_id", "name"] as const },
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: { enabled: true, mode: "at_period_end" as const },
    subscription_update: {
      enabled: true,
      default_allowed_updates: ["price"] as const,
      products: portal,
      proration_behavior: "create_prorations" as const,
      trial_update_behavior: "end_trial" as const,
    },
  },
};
const existing = (await s.billingPortal.configurations.list({ is_default: true })).data[0];
if (existing) await s.billingPortal.configurations.update(existing.id, settings as never);
else await s.billingPortal.configurations.create(settings as never);
console.log("Billing portal is ready.");
