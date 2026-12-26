import { providers } from "./config";
import { isProduction, optional } from "./env";

const DEFAULTS = {
  dataforseo: providers.dataforseo.baseUrl,
  brightdata: providers.brightdata.baseUrl,
  perplexity: providers.perplexity.baseUrl,
  claude: providers.claude.baseUrl,
  grok: providers.grok.baseUrl,
  llm: "https://api.anthropic.com",
  resend: "https://api.resend.com",
  turnstile: "https://challenges.cloudflare.com",
  google: "https://oauth2.googleapis.com",
  google_accounts: "https://accounts.google.com",
  ga4: "https://analyticsdata.googleapis.com",
  ga4_admin: "https://analyticsadmin.googleapis.com",
  gsc: "https://searchconsole.googleapis.com",
  google_ads: "https://googleads.googleapis.com",
  merchant: "https://merchantapi.googleapis.com",
  google_drive: "https://www.googleapis.com",
  hubspot: "https://api.hubapi.com",
  hubspot_app: "https://app.hubspot.com",
  klaviyo: "https://a.klaviyo.com",
  klaviyo_app: "https://klaviyo.com",
  adobe: "https://analytics.adobe.io",
  adobe_ims: "https://ims-na1.adobelogin.com",
  webflow: "https://api.webflow.com",
  webflow_app: "https://webflow.com",
  trello: "https://api.trello.com",
  exchange: "https://www.ecb.europa.eu",
  salesforce: "https://login.salesforce.com",
  vercel: "https://api.vercel.com",
} as const;
export type Service = keyof typeof DEFAULTS;

/** Tests and local development point services at the mock server with MOCK_BASE_URL. Production ignores it. */
export function endpoint(service: Service): string {
  const mock = optional("MOCK_BASE_URL");
  return mock && !isProduction() ? mock : DEFAULTS[service];
}
/** Customer-hosted systems (Shopify, WooCommerce, WordPress) go through this so tests can stand in for them. */
export function customerHost(host: string): string {
  const mock = optional("MOCK_BASE_URL");
  return mock && !isProduction() && host.endsWith(".example") ? `${mock}/site/${host}` : `https://${host}`;
}
/** Address lists that crawler owners publish. */
export function publicList(url: string): string {
  const mock = optional("MOCK_BASE_URL");
  return mock && !isProduction() ? `${mock}/lists/${url.replace(/^https?:\/\//, "")}` : url;
}
