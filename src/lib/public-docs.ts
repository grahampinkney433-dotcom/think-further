import { readFileSync } from "node:fs";
import { join } from "node:path";
import { leads, plan, plans } from "./config";
import { optional } from "./env";

export const LEGAL = [
  ["terms", "Terms of service"],
  ["privacy", "Privacy notice"],
  ["dpa", "Data processing agreement"],
  ["sub-processors", "Sub-processors"],
  ["cookies", "Cookie notice"],
] as const;
export const isLegal = (slug: string): boolean => LEGAL.some(([s]) => s === slug);

const FILL: Record<string, () => string> = {
  entity: () => optional("LEGAL_ENTITY") ?? "[company name]",
  address: () => optional("LEGAL_ADDRESS") ?? "[registered address]",
  ico: () => optional("ICO_NUMBER") ?? "[registration number]",
  email: () => optional("SUPPORT_EMAIL") ?? "[contact email]",
  "trial-days": () => String(plans.trialDays),
  "trial-prompts": () => String(plan("trial").prompts),
  "starter-price": () => `$${plan("starter").priceUsd}`,
  "reminder-days": () => String(plans.trialReminderDaysBefore),
  "pause-days": () => String(plans.graceTrackingDays),
  "lead-months": () => String(leads.monthsWithoutConsent),
  "lead-months-yes": () => String(leads.monthsWithConsent),
  "grace-days": () => String(plans.graceDays),
  "delete-days": () => String(plans.retentionDaysAfterCancel),
};
const read = (path: string) => readFileSync(join(process.cwd(), "docs", path), "utf8").replace(/\{\{([\w-]+)\}\}/g, (_, k: string) => FILL[k]());
export const legalText = (slug: string): string => read(`legal/${slug}.md`);
export const pageText = (name: "security" | "changelog"): string => read(`public/${name}.md`);
/** The date a lawyer signed the pages off. Until it is set, every legal page says that it is a draft. */
export const legalApproved = (): string | undefined => optional("LEGAL_APPROVED_ON");
