import { describe, expect, it } from "vitest";
import { classifyPrompt } from "@/lib/classify";
import { classifySource, findMentions, type TrackedBrand } from "@/lib/extract";
import { findPersonalData, redact } from "@/lib/pii";
import { diffText, isQuoted, plainText, sentenceAt } from "@/lib/text";

const b = (id: string, name: string, x: Partial<TrackedBrand> = {}): TrackedBrand => ({ id, name, kind: "competitor", aliases: [], domains: [], context_words: [], exclude_phrases: [], ...x });
const own = b("own", "Fernbrook Coffee", { kind: "own", aliases: ["Fernbrook"], domains: ["fernbrook.example"] });
const ids = (md: string, brands: TrackedBrand[]) => findMentions(md, brands).mentions.map((m) => `${m.brandId}:${m.position}`);

describe("mentions", () => {
  it("orders brands by first mention and keeps the sentence", () => {
    const r = findMentions("1. **Old Quay** is first.\n2. **Fernbrook Coffee** roasts to order. Fernbrook ships fast.", [own, b("q", "Old Quay")]);
    expect(r.mentions.map((m) => [m.brandId, m.position, m.occurrences])).toEqual([
      ["q", 1, 1],
      ["own", 2, 2],
    ]);
    expect(r.mentions[1].quote).toBe("Fernbrook Coffee roasts to order.");
  });
  it("does not find a name inside another word, a link address or a source chip", () => {
    expect(ids("Fernbrooks and Nextdoor", [own, b("n", "Next")])).toEqual([]);
    expect(ids("Read [this](https://oldquay.example/old-quay) now", [b("q", "Old Quay", { domains: ["oldquay.example"] })])).toEqual([]);
    expect(ids("Freshness matters ([Old Quay](https://oldquay.example)).", [b("q", "Old Quay")])).toEqual([]);
  });
  it("needs proof for names that are everyday words", () => {
    const next = b("n", "Next");
    expect(ids("Next, compare prices. The next step is easy.", [next])).toEqual([]);
    expect(ids("Try John Lewis or Next for school shirts.", [next])).toEqual(["n:1"]);
    expect(ids("1. **Next** – wide range", [next])).toEqual(["n:1"]);
    expect(ids("I like Beam lamps", [b("x", "Beam", { context_words: ["electricals"] })])).toEqual([]);
  });
  it("handles accents, ampersands, hyphens, possessives and acronyms", () => {
    expect(ids("Nescafe and Marks and Spencer's range, plus Coca Cola", [b("a", "Nescafé"), b("m", "Marks & Spencer"), b("c", "Coca-Cola")])).toEqual(["a:1", "m:2", "c:3"]);
    expect(ids("It is an IT job", [b("i", "IT")])).toEqual(["i:1"]);
    expect(ids("it is a job", [b("i", "IT")])).toEqual([]);
  });
  it("gives overlapping names to the longer one, and lets a sub-brand count for its parent", () => {
    expect(ids("Moorland Coffee Co wins", [b("m", "Moorland"), b("c", "Moorland Coffee Co")])).toEqual(["c:1"]);
    expect(ids("Fernbrook Reserve is lovely", [own, b("s", "Fernbrook Reserve", { kind: "sub_brand" })]).sort()).toEqual(["own:1", "s:1"]);
  });
  it("leaves out phrases the customer excludes", () => {
    expect(ids("Fernbrook village fair", [{ ...own, exclude_phrases: ["Fernbrook village"] }])).toEqual([]);
  });
});
describe("sources", () => {
  it.each([
    ["https://shop.fernbrook.example/a", "owned"],
    ["https://oldquay.example", "competitor"],
    ["https://old.reddit.com/r/x", "forum"],
    ["https://www.youtube.com/watch?v=1", "video"],
    ["https://uk.trustpilot.com/review/x", "review"],
    ["https://en.wikipedia.org/wiki/X", "reference"],
    ["https://www.amazon.co.uk/dp/1", "marketplace"],
    ["https://somesite.example/best-coffee", "editorial"],
    ["https://somesite.example/about", "other"],
  ])("%s is %s", (url, type) => {
    expect(classifySource(url, [own, b("q", "Old Quay", { domains: ["oldquay.example"] })])?.type).toBe(type);
  });
});
describe("text", () => {
  it("reads markdown as a person would", () => {
    expect(plainText("## Title\n- **A** _b_ [c](https://x.example)[1]\n\n| a | b |\n|---|---|\n| 1 | 2 |")).toBe("Title\n• A b c\n\na | b\n1 | 2");
  });
  it("finds the sentence and checks quotes", () => {
    expect(sentenceAt("One. Two is here. Three.", 6)).toBe("Two is here.");
    expect(isQuoted("Two is “here”", "One. Two is here. Three.")).toBe(true);
    expect(isQuoted("Four", "One. Two.")).toBe(false);
  });
  it("shows what changed", () => {
    expect(
      diffText("a b c", "a x c")
        .filter((p) => p.kind !== "same")
        .map((p) => [p.kind, p.text]),
    ).toEqual([
      ["removed", "b"],
      ["added", "x"],
    ]);
  });
});
describe("personal data", () => {
  it.each([
    ["ask jo@example.com about it", "an email address"],
    ["call 07700 900123 today", "a phone number"],
    ["ring +44 20 7946 0958", "a phone number"],
    ["card 4242 4242 4242 4242", "a bank card number"],
    ["roofers near 14 Acacia Avenue", "a street address"],
    ["my name is Sam and I need a boiler", "someone's name"],
  ])("spots it in %s", (text, kind) => {
    expect(findPersonalData(text)).toBe(kind);
    if (kind !== "someone's name") expect(redact(text)).toContain("[");
  });
  it.each(["best laptops under £1,000 in 2026", "iphone 17 vs pixel 11", "24 hour plumber leeds", "best 0% credit cards 2026 2027", "is 10000 steps a day enough"])("leaves %s alone", (text) => {
    expect(findPersonalData(text)).toBeNull();
    expect(redact(text)).toBe(text);
  });
});
it("sorts prompts by what the person wants", () => {
  expect(classifyPrompt("best coffee subscription in the uk", [own])).toEqual({ branded: false, intent: "commercial", funnel: "consideration" });
  expect(classifyPrompt("is fernbrook coffee any good", [own])).toEqual({ branded: true, intent: "commercial", funnel: "decision" });
  expect(classifyPrompt("buy coffee beans online", [own]).intent).toBe("transactional");
  expect(classifyPrompt("how is coffee roasted", [own])).toEqual({ branded: false, intent: "informational", funnel: "awareness" });
});
