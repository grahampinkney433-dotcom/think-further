import { scoring } from "./config";

/**
 * The only place a metric is defined. Dashboards, reports, the API and the assistant all call these.
 * Everything is worked out from sums, so a rate over a month is the same whichever way the rows are grouped.
 */
export type Totals = {
  validAnswers: number;
  noAnswer: number;
  failedRuns: number;
  answersWithCitations: number;
  mentions: number;
  citations: number; // answers that cite one of the brand's domains
  positionSum: number;
  positionWeight: number;
  sentimentSum: number;
  sentimentN: number;
  recommended: number;
  judged: number;
};
export const EMPTY: Totals = {
  validAnswers: 0,
  noAnswer: 0,
  failedRuns: 0,
  answersWithCitations: 0,
  mentions: 0,
  citations: 0,
  positionSum: 0,
  positionWeight: 0,
  sentimentSum: 0,
  sentimentN: 0,
  recommended: 0,
  judged: 0,
};
export const add = (a: Totals, b: Totals): Totals => Object.fromEntries(Object.keys(EMPTY).map((k) => [k, a[k as keyof Totals] + b[k as keyof Totals]])) as Totals;

export type Rate = { value: number | null; low: number | null; high: number | null; k: number; n: number };
export function wilson(k: number, n: number, z = scoring.confidenceZ): { low: number; high: number } {
  if (n <= 0) return { low: 0, high: 1 };
  const p = k / n,
    z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z / (1 + z2 / n)) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return { low: k === 0 ? 0 : Math.max(0, centre - half), high: k === n ? 1 : Math.min(1, centre + half) };
}
export const rate = (k: number, n: number): Rate => (n > 0 ? { value: k / n, ...wilson(k, n), k, n } : { value: null, low: null, high: null, k, n });

export const positionWeight = (position: number): number => scoring.positionWeights[position - 1] ?? scoring.positionFloor;
const positionQuality = (average: number): number => Math.max(0, 1 - (average - 1) / (scoring.maxPositionForScore - 1));

export type Weights = { mention: number; citation: number; position: number; sentiment: number; recommendation: number };
export const DEFAULT_WEIGHTS: Weights = scoring.alugenceScoreWeights;
export type ScorePart = { key: keyof Weights; weight: number; value: number | null };

export type Metrics = {
  mentionRate: Rate;
  citationRate: Rate;
  shareOfVoice: Rate;
  weightedShare: number | null;
  averagePosition: number | null;
  sentiment: number | null;
  sentimentN: number;
  recommendationRate: Rate;
  failureRate: Rate;
  score: number | null;
  scoreParts: ScorePart[];
  validAnswers: number;
  noAnswer: number;
};
/** `all` holds the sums for every tracked brand together, for shares. */
export function metricsFor(own: Totals, all: { mentions: number; positionWeight: number }, weights: Weights = DEFAULT_WEIGHTS): Metrics {
  const mentionRate = rate(own.mentions, own.validAnswers);
  const citationRate = rate(own.citations, own.answersWithCitations);
  // Judged only when a brand is named, so an answer that never names it counts as "not recommended".
  const unjudged = own.mentions - own.judged;
  const recommendationRate = own.judged > 0 || own.mentions === 0 ? rate(own.recommended, own.validAnswers - unjudged) : rate(0, 0);
  const averagePosition = own.mentions ? own.positionSum / own.mentions : null;
  const sentiment = own.sentimentN ? own.sentimentSum / own.sentimentN : null;
  const m = mentionRate.value;
  // Position and sentiment only exist when a brand is named. Scaling them by mention rate stops one lucky answer scoring highly.
  const parts: ScorePart[] = [
    { key: "mention", weight: weights.mention, value: m },
    { key: "citation", weight: weights.citation, value: citationRate.value },
    { key: "position", weight: weights.position, value: m === null ? null : averagePosition === null ? 0 : m * positionQuality(averagePosition) },
    { key: "sentiment", weight: weights.sentiment, value: m === null ? null : m === 0 ? 0 : sentiment === null ? null : (m * (sentiment + 1)) / 2 },
    { key: "recommendation", weight: weights.recommendation, value: recommendationRate.value },
  ];
  const usable = parts.filter((p) => p.value !== null && p.weight > 0);
  const total = usable.reduce((s, p) => s + p.weight, 0);
  return {
    mentionRate,
    citationRate,
    recommendationRate,
    averagePosition,
    sentiment,
    sentimentN: own.sentimentN,
    shareOfVoice: rate(own.mentions, all.mentions),
    weightedShare: all.positionWeight > 0 ? own.positionWeight / all.positionWeight : null,
    failureRate: rate(own.failedRuns, own.failedRuns + own.validAnswers + own.noAnswer),
    score: m === null || !total ? null : Math.round((usable.reduce((s, p) => s + p.weight * (p.value as number), 0) / total) * 100),
    scoreParts: parts,
    validAnswers: own.validAnswers,
    noAnswer: own.noAnswer,
  };
}

export type Trend = { direction: "up" | "down" | "flat"; change: number; certain: boolean } | null;
/** An arrow only when the two intervals do not overlap and both samples are big enough. */
export function trend(now: Rate, before: Rate): Trend {
  if (now.value === null || before.value === null || Math.min(now.n, before.n) < scoring.minSampleForTrend) return null;
  const change = now.value - before.value;
  const certain = (now.low as number) > (before.high as number) || (now.high as number) < (before.low as number);
  return { direction: !certain ? "flat" : change > 0 ? "up" : "down", change, certain };
}

/** Difference between two rates with a 95% interval (Newcombe). Used for before and after tests. */
export function difference(a: Rate, b: Rate): { value: number; low: number; high: number } | null {
  if (a.value === null || b.value === null) return null;
  const d = a.value - b.value;
  return { value: d, low: d - Math.hypot(a.value - (a.low as number), (b.high as number) - b.value), high: d + Math.hypot((a.high as number) - a.value, b.value - (b.low as number)) };
}

export type Opportunity = { score: number; parts: { demand: number; value: number; gap: number; ease: number }; assumed: ("demand" | "value")[] };
const INTENT_VALUE: Record<string, number> = { transactional: 1, commercial: 0.8, navigational: 0.4, informational: 0.35 };
/** `demandTop` is the highest demand among the project's prompts. Unknown demand is taken as the middle and flagged. */
export function opportunity(i: {
  demand: number | null;
  demandTop: number;
  commercialValue: number | null;
  intent: string;
  mentionRate: number | null;
  topCompetitorRate: number | null;
  topSourceShare: number | null;
}): Opportunity {
  const assumed: Opportunity["assumed"] = [];
  let demand = 0.5;
  if (i.demand === null || !i.demandTop) assumed.push("demand");
  else demand = Math.max(0.05, Math.log1p(i.demand) / Math.log1p(i.demandTop));
  if (i.commercialValue === null) assumed.push("value");
  const value = Math.min(1, Math.max(0, i.commercialValue ?? INTENT_VALUE[i.intent] ?? 0.5));
  const gap = 1 - (i.mentionRate ?? 0);
  // Harder when one rival is named nearly every time, or when nearly all links go to one site.
  const ease = 1 - 0.5 * (i.topCompetitorRate ?? 0.5) - 0.3 * (i.topSourceShare ?? 0.3);
  return { score: Math.round(demand * value * gap * ease * 100), parts: { demand, value, gap, ease }, assumed };
}
/** Money and counts split into parts, where an interval would mean nothing. */
export const share = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);
export const accuracyRate = (matching: number, checked: number): Rate => rate(matching, checked);
