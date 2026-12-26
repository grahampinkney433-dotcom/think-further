/** Writes .env.local for development. Every value is local-only, and .env.local is never committed. */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { SignJWT } from "jose";

const service = await new SignJWT({ role: "service_role" })
  .setProtectedHeader({ alg: "HS256" })
  .setExpirationTime("10y")
  .setAudience("authenticated")
  .sign(new TextEncoder().encode("local-only-jwt-secret-with-at-least-32-characters"));
export const devEnv: Record<string, string> = {
  APP_ENV: "development",
  DISABLE_RATE_LIMITS: "true",
  APP_URL: "http://localhost:3000",
  MOCK_BASE_URL: "http://localhost:4010",
  DATABASE_URL: "postgres://postgres@127.0.0.1:54329/alugence",
  SUPABASE_URL: "http://localhost:4010",
  SUPABASE_PUBLISHABLE_KEY: "local",
  SUPABASE_SECRET_KEY: service,
  ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  PERSON_HASH_SALT: randomBytes(16).toString("hex"),
  STRIPE_SECRET_KEY: "sk_test_local",
  STRIPE_WEBHOOK_SECRET: "whsec_local",
  RESEND_API_KEY: "local",
  DATAFORSEO_LOGIN: "mock",
  DATAFORSEO_PASSWORD: "mock",
  BRIGHTDATA_API_KEY: "mock",
  BRIGHTDATA_SERP_ZONE: "mock",
  PERPLEXITY_API_KEY: "local",
  ANSWERS_CLAUDE_API_KEY: "local",
  ANSWERS_CLAUDE_MODEL: "mock-model",
  XAI_API_KEY: "local",
  XAI_MODEL: "mock-model",
  LLM_API_KEY: "local",
  LLM_SMALL_MODEL: "mock-small",
  LLM_STRONG_MODEL: "mock-strong",
  TURNSTILE_SITE_KEY: "local",
  TURNSTILE_SECRET_KEY: "local",
  SNAPSHOT_API_KEY: "local-snapshot-key",
  EARLY_FEATURES: "all",
  GOOGLE_CLIENT_ID: "local",
  GOOGLE_CLIENT_SECRET: "local",
  SHOPIFY_CLIENT_ID: "local",
  SHOPIFY_CLIENT_SECRET: "local-shopify-secret",
  HUBSPOT_CLIENT_ID: "local",
  HUBSPOT_CLIENT_SECRET: "local",
  SALESFORCE_CLIENT_ID: "local",
  SALESFORCE_CLIENT_SECRET: "local",
  KLAVIYO_CLIENT_ID: "local",
  KLAVIYO_CLIENT_SECRET: "local",
  WEBFLOW_CLIENT_ID: "local",
  WEBFLOW_CLIENT_SECRET: "local",
  PLATFORM_ADMIN_EMAILS: "admin@example.com",
};
if (process.argv[1]?.endsWith("dev-env.ts")) {
  writeFileSync(
    ".env.local",
    `${Object.entries(devEnv)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n")}\n`,
  );
  console.log("Wrote .env.local");
}
