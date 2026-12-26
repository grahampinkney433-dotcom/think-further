import type { Channel, Visit } from "@/lib/attribution";

export type Credentials = { accessToken?: string; refreshToken?: string; expiresAt?: number; [k: string]: string | number | undefined };
export type OrderIn = {
  externalId: string;
  orderedAt: string;
  person?: string | null;
  visitRef?: string | null;
  first?: Visit | null;
  last?: Visit | null;
  landingPage?: string | null;
  isNew?: boolean | null;
  region?: string | null;
  category?: string | null;
  segment?: string | null;
  gross: number;
  refunded: number;
  margin?: number | null;
  currency: string;
  skus: string[];
  declared?: string | null;
};
export type LeadIn = {
  externalId: string;
  createdOn: string;
  person?: string | null;
  visitRef?: string | null;
  first?: Visit | null;
  last?: Visit | null;
  landingPage?: string | null;
  segment?: string | null;
  region?: string | null;
  stage: "lead" | "qualified" | "opportunity" | "won" | "lost";
  value: number;
  currency: string;
  closedOn?: string | null;
  record: "lead" | "deal" | "both";
  declared?: string | null;
};
export type ReferralIn = { day: string; channel: Channel; engine: string; landingPage: string; sessions: number; keyEvents: number; purchases: number; revenue: number; currency: string };
export type SearchIn = { day: string; query: string; clicks: number; impressions: number; position: number | null };
export type GoogleAiIn = { day: string; page: string; clicks: number; impressions: number };
export type AdTermIn = { month: string; term: string; campaign: string; clicks: number; impressions: number; cost: number; conversions: number; value: number; currency: string };
export type SegmentIn = { name: string; people: number };
export type ProductIn = {
  sku: string;
  title: string;
  brand?: string | null;
  url?: string | null;
  gtin?: string | null;
  price?: number | null;
  currency?: string | null;
  cost?: number | null;
  stock?: number | null;
  availability?: string | null;
  category?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  shipping?: string | null;
  condition?: string | null;
  mpn?: string | null;
};
export type Batch = {
  orders?: OrderIn[];
  leads?: LeadIn[];
  referral?: { system: "ga4" | "adobe"; from: string; to: string; rows: ReferralIn[] };
  search?: { from: string; to: string; rows: SearchIn[]; ai: GoogleAiIn[] };
  adTerms?: { months: string[]; rows: AdTermIn[] };
  segments?: SegmentIn[];
  products?: ProductIn[];
};
export type Account = { id: string; name: string; detail?: Record<string, string> };
export type Field = { name: string; label: string; hint?: string; secret?: boolean };
export type SyncInput = { creds: Credentials; accountId: string; settings: Record<string, string>; from: string; to: string; currency: string; site: string; save: (b: Batch) => Promise<void> };
export type Connector = {
  id: string;
  name: string;
  group: "analytics" | "shop" | "crm" | "ads" | "publish" | "tasks";
  /** What we read, in plain words. Shown before anyone connects. */
  reads: string;
  /** Environment variables our side needs. Missing ones are shown as "not available yet". */
  needs: string[];
  /** Typed in by the customer instead of, or before, signing in. */
  fields?: Field[];
  oauth?: {
    scopes: string[];
    pkce?: boolean;
    authorize: (i: { redirect: string; state: string; challenge: string; input: Record<string, string> }) => string;
    exchange: (i: { code: string; redirect: string; verifier: string; query: Record<string, string>; input: Record<string, string> }) => Promise<Credentials>;
  };
  /** Checks typed-in keys and turns them into stored credentials. */
  withKeys?: (input: Record<string, string>) => Promise<{ creds: Credentials; account?: Account }>;
  refresh?: (c: Credentials) => Promise<Credentials>;
  revoke?: (c: Credentials) => Promise<void>;
  /** When one sign-in can reach several properties or accounts, the customer picks one. */
  accounts?: (c: Credentials) => Promise<Account[]>;
  /** How far back the first sync goes, when the usual period would be too slow. */
  firstDays?: number;
  sync?: (i: SyncInput) => Promise<void>;
  /** Saves a draft and returns where to find it. Nothing goes live from here. */
  publish?: (i: { creds: Credentials; accountId: string; settings: Record<string, string>; draft: Draft }) => Promise<{ id: string; url: string }>;
  /** Copies one task out. */
  addTask?: (i: { creds: Credentials; accountId: string; task: { title: string; detail: string; due: string | null } }) => Promise<{ url: string }>;
};
export type Draft = { title: string; html: string; summary: string; slug: string; author: string };
