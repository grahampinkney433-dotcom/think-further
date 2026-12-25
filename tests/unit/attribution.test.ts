import { describe, expect, it } from "vitest";
import { addSpans, channelOfGroup, classifyDeclared, classifyVisit, influence, pathOf, type Week, worth } from "@/lib/attribution";
import { rng } from "../mocks/world";

describe("where a visit came from", () => {
  it.each([
    [{ referrer: "https://chatgpt.com/" }, "ai", "chatgpt"],
    [{ landing: "https://shop.example/p?utm_source=chatgpt.com" }, "ai", "chatgpt"],
    [{ referrer: "https://www.perplexity.ai/search/x" }, "ai", "perplexity"],
    [{ landing: "/p?utm_source=chatgpt.com&utm_medium=cpc" }, "paid", null],
    [{ referrer: "https://www.google.com/", landing: "https://a.example/?gclid=1" }, "paid", null],
    [{ referrer: "https://www.google.co.uk/" }, "organic", null],
    [{ referrer: "https://gemini.google.com/" }, "ai", "gemini"],
    [{ referrer: "https://www.instagram.com/" }, "social", null],
    [{ source: "newsletter", medium: "email" }, "email", null],
    [{ referrer: "https://blog.example/post" }, "referral", null],
    [{ referrer: "https://www.shop.example/cart", site: "shop.example" }, "direct", null],
    [{}, "direct", null],
    [{ referrer: "https://notchatgpt.com.evil.example/" }, "referral", null],
  ])("%o is %s", (v, channel, engine) => expect(classifyVisit(v)).toEqual({ channel, engine }));
  it("keeps no query string", () => expect(pathOf("https://a.example/thanks/?email=jane@example.com#x")).toBe("/thanks"));
  it("maps Google's channel names", () =>
    expect(["AI Assistant", "Organic Search", "Paid Shopping", "Cross-network", "Unassigned"].map(channelOfGroup)).toEqual(["ai", "organic", "paid", "paid", "other"]));
});
describe("what people say", () => {
  it.each([
    ["ChatGPT", "chatgpt", true],
    ["I asked chat gpt for ideas", "chatgpt", true],
    ["Google AI answers", "google_ai", true],
    ["Google search", null, false],
    ["my friend Claudette", null, false],
    ["maintenance man told me", null, false],
  ])("%s", (answer, engine, isAi) => expect(classifyDeclared(answer)).toEqual({ engine, isAi }));
});
describe("estimates", () => {
  it("are always a range made from the five inputs", () => {
    const a = { click: { low: 0.01, high: 0.05 }, conversion: { low: 0.02, high: 0.04 }, orderValue: { low: 20, high: 30 } };
    expect(worth(1000, 0.5, a)).toEqual({ low: 500 * 0.01 * 0.02 * 20, high: 500 * 0.05 * 0.04 * 30 });
    expect(
      addSpans([
        { low: 1, high: 2 },
        { low: 3, high: 5 },
      ]),
    ).toEqual({ low: 4, high: 7 }); // prettier-ignore
  });
});
describe("does visibility move searches?", () => {
  const made = (n: number, effect: number, holdoutToo = false): Week[] => {
    const r = rng(`w${n}${effect}${holdoutToo}`);
    let v = 0.3;
    const vs = Array.from({ length: n }, () => (v = Math.min(0.9, Math.max(0.05, v + (r() - 0.45) * 0.12))));
    return vs.map((x, i) => {
      const control = 1000 * (1 + 0.3 * Math.sin(i / 6)); // seasons move both, so must not count
      return { visibility: x, holdout: holdoutToo ? x : 0.2 + (r() - 0.5) * 0.1, control, outcome: control * 0.3 * Math.exp(effect * (i ? vs[i - 1] : 0.3) * 100) * (1 + (r() - 0.5) * 0.04) };
    });
  };
  it("says so when there is too little to go on", () => {
    expect(influence(made(10, 0.02), 16)).toMatchObject({ state: "not_enough" });
    expect(
      influence(
        made(40, 0.02).map((w) => ({ ...w, visibility: 0.3 })),
        16,
      ).state,
    ).toBe("not_enough"); // prettier-ignore
  });
  it("finds a real link, and the range holds the true size", () => {
    const r = influence(made(60, 0.02), 16);
    expect(r.state).toBe("link");
    if (r.state !== "not_enough") {
      expect(r.perPoint.low).toBeLessThan(0.02);
      expect(r.perPoint.high).toBeGreaterThan(0.02);
    }
  });
  it("finds nothing when nothing is there, or when prompts nobody worked on move too", () => {
    expect(influence(made(60, 0), 16).state).toBe("no_link");
    expect(influence(made(60, 0.02, true), 16)).toMatchObject({ state: "no_link", holdoutMoves: true });
  });
});
