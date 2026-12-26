import { CORE_ENGINES, PLAN_IDS, type PlanId, plan, plans, providers } from "./config";

/** One brand and two rivals, on three sites, once a week. A test compares this with what the job queues. */
export const MENTION_SEARCHES = 9;

export type PlanEconomics = {
  plan: PlanId;
  coreAnswers: number;
  coreCost: number;
  perplexityCost: number;
  analysisCost: number;
  /** The weekly search for pages that mention the brand and its two main competitors. */
  mentionsCost: number;
  creditCost: number;
  cardFee: number;
  total: number;
  margin: number | null;
  capUsd: number;
  worstCaseExclFees: number;
};

/** Recomputes the unit-economics table from config. `queue: "live"` shows why scheduled runs must use the standard queue. `backupPerAnswer` shows the same plan with Bright Data in place of DataForSEO. */
export function planEconomics(id: PlanId, queue: "standard" | "live" = "standard", backupPerAnswer?: number): PlanEconomics {
  const p = plan(id);
  const days = p.days ?? 30;
  const coreAnswers = p.prompts * CORE_ENGINES.length * days;
  const prices = providers.dataforseo.prices as unknown as Record<string, { standard: number; live: number }>;
  const coreCost = CORE_ENGINES.reduce((sum, e) => sum + p.prompts * days * (backupPerAnswer ?? prices[e.id][queue]), 0);
  const perplexityAnswers = p.prompts * p.perplexityPerMonth;
  const perplexityCost = perplexityAnswers * providers.perplexity.budgetPerAnswer;
  const analysisCost = (coreAnswers + perplexityAnswers) * providers.analysis.budgetPerAnswer;
  const mentionsCost = p.projects * MENTION_SEARCHES * (days / 7) * providers.dataforseo.prices.web_search.standard;
  const creditCost = p.modelledCreditSpendUsd;
  const cardFee = p.priceUsd > 0 ? p.priceUsd * plans.cardFee.percent + plans.cardFee.fixed : 0;
  const fixed = coreCost + perplexityCost + analysisCost + mentionsCost;
  const total = fixed + creditCost + cardFee;
  return {
    plan: id,
    coreAnswers,
    coreCost,
    perplexityCost,
    analysisCost,
    mentionsCost,
    creditCost,
    cardFee,
    total,
    margin: p.priceUsd > 0 ? (p.priceUsd - total) / p.priceUsd : null,
    capUsd: p.costCapUsd,
    worstCaseExclFees: fixed + p.credits * maxCostPerCredit(),
  };
}

/** The most expensive credit action, in dollars per credit. */
export function maxCostPerCredit(): number {
  const a = plans.credits.actions;
  const dfs = providers.dataforseo.prices;
  const analysis = providers.analysis.budgetPerAnswer;
  return Math.max(
    plans.credits.budgetPerCreditUsd,
    (dfs.llm_mentions_request + 20 * dfs.llm_mentions_row) / a.brand_research,
    (dfs.chatgpt.live + analysis) / a.recheck_core,
    (providers.perplexity.budgetPerAnswer + analysis) / a.recheck_perplexity,
    (providers.claude.budgetPerAnswer + analysis) / a.recheck_api_engine,
  );
}

export const allEconomics = (queue: "standard" | "live" = "standard") => PLAN_IDS.map((id) => planEconomics(id, queue));
