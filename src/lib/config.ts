import audit from "@config/audit.json";
import bots from "@config/bots.json";
import engines from "@config/engines.json";
import integrations from "@config/integrations.json";
import leads from "@config/leads.json";
import llm from "@config/llm.json";
import locations from "@config/locations.json";
import monitoring from "@config/monitoring.json";
import plans from "@config/plans.json";
import providers from "@config/providers.json";
import referrers from "@config/referrers.json";
import scoring from "@config/scoring.json";
import sectors from "@config/sectors.json";
import sources from "@config/sources.json";

export { audit, bots, engines, integrations, leads, llm, locations, monitoring, plans, providers, referrers, scoring, sectors, sources };

export type PlanId = keyof typeof plans.plans;
export type Plan = {
  name: string;
  priceUsd: number;
  priceGbp: number;
  purchasable: boolean;
  prompts: number;
  perplexityPerMonth: number;
  projects: number;
  countries: number | null;
  pageAudits: number;
  credits: number;
  retentionMonths: number;
  costCapUsd: number;
  modelledCreditSpendUsd: number;
  removeBranding: boolean;
  days?: number;
  fairUse: { botHitsPerMonth: number; edgePages: number; apiCallsPerDay: number };
};
export const PLAN_IDS: PlanId[] = ["trial", "starter", "growth", "agency"];
export const PAID_PLAN_IDS = PLAN_IDS.filter((id) => plans.plans[id].purchasable);
export const plan = (id: string): Plan => {
  const found = (plans.plans as unknown as Record<string, Plan>)[id];
  if (!found) throw new Error(`Unknown plan ${id}`);
  return found;
};

export type CreditAction = keyof typeof plans.credits.actions;
export const creditCost = (action: CreditAction): number => plans.credits.actions[action];

export type Engine = {
  id: string;
  name: string;
  core: boolean;
  scheduled?: string;
  route: string;
  surface: string;
  status: string;
  creditAction?: string;
  reason?: string;
};
export const ENGINES = engines as Engine[];
export const CORE_ENGINES = ENGINES.filter((e) => e.core);
export const LIVE_ENGINES = ENGINES.filter((e) => e.status === "live");
export const engine = (id: string): Engine => {
  const found = ENGINES.find((e) => e.id === id);
  if (!found) throw new Error(`Unknown engine ${id}`);
  return found;
};
export const engineName = (id: string): string => ENGINES.find((e) => e.id === id)?.name ?? id;

export type Location = (typeof locations)[number];
export const location = (country: string): Location => {
  const found = locations.find((l) => l.country === country);
  if (!found) throw new Error(`Unsupported country ${country}`);
  return found;
};
export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  es: "Spanish",
  fr: "French",
  de: "German",
  it: "Italian",
  nl: "Dutch",
  sv: "Swedish",
  da: "Danish",
  pl: "Polish",
  pt: "Portuguese",
  hi: "Hindi",
  ja: "Japanese",
  ar: "Arabic",
};

export const sectorName = (id: string | null | undefined): string | null => sectors.find((s) => s.id === id)?.name ?? null;
