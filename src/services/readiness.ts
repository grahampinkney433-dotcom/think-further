import Anthropic from "@anthropic-ai/sdk";
import { PAID_PLAN_IDS, providers } from "@/lib/config";
import { db } from "@/lib/db";
import { endpoint } from "@/lib/endpoints";
import { has, optional } from "@/lib/env";
import { requestJson } from "@/lib/http";
import { dataForSeo } from "@/providers/answers/dataforseo";
import { lookupKey, stripe } from "@/providers/stripe";

export type Check = { name: string; state: "ready" | "missing" | "optional"; detail: string };
/** The Stripe messages that src/services/billing.ts acts on. */
export const STRIPE_EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_failed",
  "invoice.paid",
];

/** Everything that has to be true before launch, checked for real. No call here costs money or changes anything. */
export async function readiness(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, good: string, bad: string, extra = false) => out.push({ name, state: ok ? "ready" : extra ? "optional" : "missing", detail: ok ? good : bad });
  const set = (name: string, keys: string[], extra = false) => add(name, has(...keys), "Set", `Set ${keys.filter((k) => !has(k)).join(", ")}`, extra);
  const live = async (name: string, keys: string[], ask: () => Promise<string>) => {
    if (!has(...keys)) return set(name, keys);
    try {
      out.push({ name, state: "ready", detail: await ask() });
    } catch (e) {
      out.push({ name, state: "missing", detail: (e as Error).message.slice(0, 200) });
    }
  };
  const production = optional("APP_ENV") === "production";
  add(
    "Production mode",
    production && !has("MOCK_BASE_URL") && !has("DISABLE_RATE_LIMITS"),
    "On, with no test shortcuts",
    "Set APP_ENV to production, and take out MOCK_BASE_URL and DISABLE_RATE_LIMITS",
  );
  add("Web address", (optional("APP_URL") ?? "").startsWith("https://"), optional("APP_URL") ?? "", "Set APP_URL to the https address");
  await live("Database", ["DATABASE_URL"], async () => {
    const [r] =
      await db()`select count(*)::int as open from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p') and not c.relispartition and not c.relrowsecurity`;
    if (r.open) throw new Error(`${r.open} tables have no access rules. Run npm run db:migrate`);
    return "Connected, and every table has access rules";
  });
  set("Sign-in", ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"]);
  add(
    "Encryption keys",
    Buffer.from(optional("ENCRYPTION_KEY") ?? "", "base64").length === 32 && (optional("PERSON_HASH_SALT") ?? "").length >= 32,
    "Set",
    "Set ENCRYPTION_KEY and PERSON_HASH_SALT as .env.example describes",
  );
  set("Background jobs", ["INNGEST_EVENT_KEY", "INNGEST_SIGNING_KEY"]);
  await live("Stripe plans", ["STRIPE_SECRET_KEY"], async () => {
    const want = PAID_PLAN_IDS.map((id) => lookupKey(id, "usd", "month"));
    const { data } = await stripe().prices.list({ lookup_keys: want, active: true, limit: 100 });
    if (want.some((k) => !data.some((p) => p.lookup_key === k))) throw new Error("Run npx tsx scripts/stripe-setup.ts to create the plans");
    return `${data.length} plans, ${data[0].livemode ? "live" : "test"} mode`;
  });
  await live("Stripe messages", ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"], async () => {
    const { data } = await stripe().webhookEndpoints.list({ limit: 100 });
    const hook = data.find((h) => h.status === "enabled" && h.url === `${optional("APP_URL")}/api/webhooks/stripe`);
    if (!hook) throw new Error("Add a webhook in Stripe that points to /api/webhooks/stripe");
    const gone = STRIPE_EVENTS.filter((e) => !(hook.enabled_events as string[]).some((x) => x === e || x === "*"));
    if (gone.length) throw new Error(`The webhook also needs: ${gone.join(", ")}`);
    return "Webhook found";
  });
  await live("Answers from DataForSEO", ["DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD"], async () => {
    const r = await dataForSeo("appendix/user_data");
    const balance = Number(r.tasks?.[0]?.result?.[0]?.money?.balance ?? 0);
    if (balance < 10) throw new Error(`The balance is $${balance.toFixed(2)}. Top it up`);
    return `Balance $${balance.toFixed(2)}`;
  });
  set("Answers from Perplexity", ["PERPLEXITY_API_KEY"]);
  await live("Analysis and writing", ["LLM_API_KEY", "LLM_SMALL_MODEL", "LLM_STRONG_MODEL"], async () => {
    const client = new Anthropic({ apiKey: optional("LLM_API_KEY"), baseURL: endpoint("llm"), maxRetries: 1, timeout: 15_000 });
    for (const name of ["LLM_SMALL_MODEL", "LLM_STRONG_MODEL"])
      await client.models.retrieve(optional(name) as string).catch(() => {
        throw new Error(`The key, or the name in ${name}, was not accepted`);
      });
    return "Key and both models accepted";
  });
  await live("Email", ["RESEND_API_KEY", "EMAIL_FROM"], async () => {
    const r = await requestJson<{ data?: { name: string; status: string }[] }>("Resend", `${endpoint("resend")}/domains`, { headers: { authorization: `Bearer ${optional("RESEND_API_KEY")}` } });
    const host = (optional("EMAIL_FROM") ?? "").split("@").pop()?.replace(">", "") ?? "";
    if (!r.data?.some((d) => d.status === "verified" && (host === d.name || host.endsWith(`.${d.name}`)))) throw new Error(`${host} is not verified in Resend. Add its DNS records`);
    return `${host} is verified`;
  });
  set("Human check (Turnstile)", ["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"]);
  add("Website's free check", (optional("SNAPSHOT_API_KEY") ?? "").length >= 32, "Set", "Set SNAPSHOT_API_KEY, and the same value in wp-config.php");
  set("Error reports", ["SENTRY_DSN"]);
  set("Who runs the platform", ["PLATFORM_ADMIN_EMAILS", "SUPPORT_EMAIL"]);
  set("Company details", ["LEGAL_ENTITY", "LEGAL_ADDRESS", "ICO_NUMBER"]);
  add("Legal pages", has("LEGAL_APPROVED_ON"), `Approved ${optional("LEGAL_APPROVED_ON")}`, "Set LEGAL_APPROVED_ON once a lawyer has signed the pages off");
  set("Google connections", ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], true);
  set("Shopify connection", ["SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET"], true);
  set("HubSpot connection", ["HUBSPOT_CLIENT_ID", "HUBSPOT_CLIENT_SECRET"], true);
  set("Salesforce connection", ["SALESFORCE_CLIENT_ID", "SALESFORCE_CLIENT_SECRET"], true);
  set("Klaviyo connection", ["KLAVIYO_CLIENT_ID", "KLAVIYO_CLIENT_SECRET"], true);
  set("Webflow connection", ["WEBFLOW_CLIENT_ID", "WEBFLOW_CLIENT_SECRET"], true);
  set("Backup answers (Bright Data)", ["BRIGHTDATA_API_KEY", "BRIGHTDATA_SERP_ZONE"], !providers.brightdata.enabled);
  set("Claude answers", ["ANSWERS_CLAUDE_API_KEY", "ANSWERS_CLAUDE_MODEL"], true);
  set("Grok answers", ["XAI_API_KEY", "XAI_MODEL"], true);
  set("Customers' own report addresses", ["VERCEL_TOKEN", "VERCEL_PROJECT_ID"], true);
  return out;
}
