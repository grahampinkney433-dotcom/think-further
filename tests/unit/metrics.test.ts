import { describe, expect, it } from "vitest";
import { add, difference, EMPTY, metricsFor, opportunity, rate, type Totals, trend, wilson } from "@/lib/metrics";

const t = (x: Partial<Totals>): Totals => ({ ...EMPTY, ...x });
describe("intervals", () => {
  it("matches published Wilson values", () => {
    const { low, high } = wilson(8, 10);
    expect(low).toBeCloseTo(0.4902, 3);
    expect(high).toBeCloseTo(0.9433, 3);
    expect(wilson(0, 20).low).toBe(0);
    expect(wilson(0, 20).high).toBeCloseTo(0.1611, 3);
    expect(wilson(20, 20).high).toBe(1);
  });
  it("gives no number when there is no sample", () => {
    expect(rate(0, 0).value).toBeNull();
    const m = metricsFor(t({ failedRuns: 5 }), { mentions: 0, positionWeight: 0 });
    expect([m.score, m.mentionRate.value, m.shareOfVoice.value, m.averagePosition, m.sentiment]).toEqual([null, null, null, null, null]);
    expect(m.failureRate.value).toBe(1);
  });
});
describe("definitions", () => {
  const own = t({
    validAnswers: 20,
    noAnswer: 3,
    failedRuns: 2,
    answersWithCitations: 10,
    mentions: 10,
    citations: 4,
    positionSum: 15,
    positionWeight: 8,
    sentimentSum: 3,
    sentimentN: 10,
    recommended: 5,
    judged: 10,
  });
  const m = metricsFor(own, { mentions: 40, positionWeight: 20 });
  it("follows the written formulas", () => {
    expect(m.mentionRate.value).toBe(0.5);
    expect(m.citationRate.value).toBe(0.4);
    expect(m.shareOfVoice.value).toBe(0.25);
    expect(m.weightedShare).toBe(0.4);
    expect(m.averagePosition).toBe(1.5);
    expect(m.sentiment).toBeCloseTo(0.3);
    expect(m.recommendationRate.value).toBe(0.25);
    expect(m.failureRate.value).toBeCloseTo(2 / 25);
  });
  it("scores by hand to the same number", () => {
    const expected = (35 * 0.5 + 20 * 0.4 + 15 * 0.5 * (1 - 0.5 / 9) + 10 * 0.5 * 0.65 + 20 * 0.25) / 100;
    expect(m.score).toBe(Math.round(expected * 100));
  });
  it("stays between 0 and 100", () => {
    const perfect = metricsFor(
      t({ validAnswers: 9, answersWithCitations: 9, mentions: 9, citations: 9, positionSum: 9, positionWeight: 9, sentimentSum: 9, sentimentN: 9, recommended: 9, judged: 9 }),
      { mentions: 9, positionWeight: 9 },
    );
    expect(perfect.score).toBe(100);
    expect(metricsFor(t({ validAnswers: 9, answersWithCitations: 9 }), { mentions: 9, positionWeight: 9 }).score).toBe(0);
  });
  it("does not reward one lucky answer", () => {
    const lucky = metricsFor(t({ validAnswers: 100, answersWithCitations: 100, mentions: 1, positionSum: 1, positionWeight: 1, sentimentSum: 1, sentimentN: 1, recommended: 1, judged: 1 }), {
      mentions: 100,
      positionWeight: 80,
    });
    expect(lucky.score).toBeLessThanOrEqual(2);
  });
  it("leaves out what was not analysed instead of scoring it as zero", () => {
    const raw = metricsFor(t({ validAnswers: 10, answersWithCitations: 10, mentions: 10, citations: 10, positionSum: 10, positionWeight: 10 }), { mentions: 10, positionWeight: 10 });
    expect(raw.recommendationRate.value).toBeNull();
    expect(raw.score).toBe(100);
  });
  it("adds up the same however rows are grouped", () => {
    expect(metricsFor(add(own, own), { mentions: 80, positionWeight: 40 }).mentionRate.value).toBe(m.mentionRate.value);
  });
});
describe("trends", () => {
  it("shows no arrow while intervals overlap", () => {
    expect(trend(rate(6, 10), rate(5, 10))?.direction).toBe("flat");
    expect(trend(rate(90, 100), rate(50, 100))).toMatchObject({ direction: "up", certain: true });
    expect(trend(rate(50, 100), rate(90, 100))?.direction).toBe("down");
    expect(trend(rate(3, 3), rate(0, 100))).toBeNull();
  });
  it("gives a difference with an interval that covers it", () => {
    const d = difference(rate(56, 70), rate(48, 80));
    expect(d?.value).toBeCloseTo(0.2, 3);
    expect(d?.low).toBeCloseTo(0.0524, 3);
    expect(d?.high).toBeCloseTo(0.3339, 3);
  });
});
describe("opportunity", () => {
  const base = { demand: 1000, demandTop: 1000, commercialValue: 1, intent: "commercial", mentionRate: 0, topCompetitorRate: 0, topSourceShare: 0 };
  it("falls as visibility rises and flags what it assumed", () => {
    expect(opportunity(base).score).toBe(100);
    expect(opportunity({ ...base, mentionRate: 1 }).score).toBe(0);
    expect(opportunity({ ...base, topCompetitorRate: 1 }).score).toBe(50);
    expect(opportunity({ ...base, demand: null, commercialValue: null }).assumed).toEqual(["demand", "value"]);
  });
});
