import { has } from "@/lib/env";
import { adobe, hubspot, klaviyo, salesforce } from "./crm";
import { ga4, googleAds, gsc } from "./google";
import { googleDocs, shopifyBlog, trello, webflow, wordpress } from "./publish";
import { productFeed, shopifyConnector, woocommerce } from "./shops";
import type { Connector } from "./types";

export const CONNECTORS: Connector[] = [ga4, gsc, shopifyConnector, woocommerce, productFeed, hubspot, salesforce, klaviyo, googleAds, adobe, wordpress, shopifyBlog, webflow, googleDocs, trello];
export const connector = (id: string): Connector | undefined => CONNECTORS.find((c) => c.id === id);
/** False until our own app registration with the provider is set up. Shopify's private-app route still works without it. */
export const oauthReady = (c: Connector): boolean => Boolean(c.oauth && has(...c.needs));
export const connectable = (c: Connector): boolean => oauthReady(c) || Boolean(c.withKeys);
