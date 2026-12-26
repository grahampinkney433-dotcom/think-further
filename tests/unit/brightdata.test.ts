import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { providers } from "@/lib/config";
import { planEconomics } from "@/lib/economics";
import { providerById, providerFor } from "@/providers/answers";
import { brightdata } from "@/providers/answers/brightdata";
import { mockEnv } from "../mock-env";
import { bright } from "../mocks/brightdata";
import { startMocks } from "../mocks/server";

let mocks: { url: string; close: () => void };
const ask = (engine: string, prompt = "best coffee beans", city: string | null = null) => ({ engine, prompt, country: "GB", city, language: "en", tag: `${engine}:${prompt}` });
beforeAll(async () => {
  mocks = await startMocks(4710, 4770);
  mockEnv(mocks.url);
});
afterEach(() => {
  (providers.brightdata as { enabled: boolean }).enabled = false;
});
afterAll(() => mocks.close());

describe("the backup provider", () => {
  it("is off, and takes over only the four daily engines when turned on", () => {
    expect(providers.brightdata.enabled).toBe(false);
    for (const e of ["chatgpt", "gemini", "ai_overviews", "ai_mode"]) expect(providerFor(e)?.id).toBe("dataforseo");
    (providers.brightdata as { enabled: boolean }).enabled = true;
    for (const e of ["chatgpt", "gemini", "ai_overviews", "ai_mode"]) expect(providerFor(e)?.id).toBe("brightdata");
    expect(providerFor("perplexity")?.id).toBe("perplexity");
    expect(providerById("dataforseo")?.id).toBe("dataforseo"); // answers already asked for are still collected
    const zone = process.env.BRIGHTDATA_SERP_ZONE;
    delete process.env.BRIGHTDATA_SERP_ZONE;
    expect(providerFor("chatgpt")?.id).toBe("dataforseo"); // no keys, no switch
    process.env.BRIGHTDATA_SERP_ZONE = zone;
  });
  it("asks in the queue, waits and reads the answer", async () => {
    for (const engine of ["chatgpt", "gemini", "ai_mode"]) {
      const [s] = await brightdata.submit([ask(engine)], "standard");
      if (!("taskId" in s)) throw new Error("no task");
      expect((await brightdata.poll(engine, s.taskId, ask(engine))).state).toBe("waiting");
      const p = await brightdata.poll(engine, s.taskId, ask(engine));
      if (p.state !== "done") throw new Error("not done");
      expect(p.answer).toMatchObject({ engine, surface: "Interface", hasAnswer: true, costUsd: 0.0015 });
      expect(p.answer.citations[0]).toMatchObject({ position: 1, url: expect.stringMatching(/^https:/) });
    }
  });
  it("answers on the spot for AI Overviews and for live checks, even when it first hands back a reference", async () => {
    for (const [engine, prompt] of [
      ["ai_overviews", "best coffee beans"],
      ["chatgpt", "best coffee beans"],
      ["chatgpt", "slow coffee question"],
    ]) {
      const [s] = await brightdata.submit([ask(engine, prompt)], "live");
      expect("answer" in s && s.answer.engine).toBe(engine);
    }
    expect(bright.calls).toContain("/request");
  });
  it("counts a missing AI Overview as a finding, not a fault, and refuses to swap a city for a country", async () => {
    expect(brightdata.normalise("ai_overviews", { organic: [] }, ask("ai_overviews"))).toMatchObject({ hasAnswer: false, citations: [] });
    expect((await brightdata.submit([ask("chatgpt", "x y z", "Leeds,England,United Kingdom")], "standard"))[0]).toMatchObject({ retry: false, costUsd: 0 });
  });
  it("reads nested overview text without losing the lists", () => {
    const a = brightdata.normalise(
      "ai_overviews",
      { ai_overview: { texts: [{ snippet: "Top picks:", list: [{ snippet: "One" }, { snippet: "Two" }] }], references: [{ href: "https://a.example/x", title: "A" }] } },
      ask("ai_overviews"),
    );
    expect(a.markdown).toBe("Top picks:\n\nOne\n\nTwo");
    expect(a.citations[0].url).toBe("https://a.example/x");
  });
  it("keeps every plan above the lowest margin we accept, but needs higher cost caps on the bigger plans", () => {
    for (const id of ["starter", "growth", "agency"] as const) {
      const e = planEconomics(id, "standard", providers.brightdata.pricePerAnswer);
      expect(e.margin).toBeGreaterThan(0.35);
      // RUNBOOKS.md says to raise these two caps before switching.
      expect(e.worstCaseExclFees <= e.capUsd).toBe(id === "starter");
    }
  });
});
