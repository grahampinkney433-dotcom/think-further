import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { plan, plans } from "@/lib/config";
import { comingSoon } from "@/lib/features";
import { helpText } from "@/lib/help";
import { legalText, pageText } from "@/lib/public-docs";
import { CONNECTORS } from "@/providers/integrations";

const soon = ["ga4", "gsc", "adobe", "google_ads", "wordpress", "shopify_blog", "webflow", "google_docs", "sso"];
describe("what we say is ready", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("holds back the four features nobody has proven with a real account", () => {
    vi.stubEnv("EARLY_FEATURES", "");
    for (const id of soon) expect(comingSoon(id)).toBe(true);
    for (const c of CONNECTORS) expect(comingSoon(c.id)).toBe(soon.includes(c.id));
    vi.stubEnv("EARLY_FEATURES", "ga4, gsc");
    expect([comingSoon("ga4"), comingSoon("gsc"), comingSoon("adobe")]).toEqual([false, false, true]);
  });
  it("never lists them as ready in the help and public pages", () => {
    const lines = ["start", "billing", "content", "revenue", "settings"].flatMap((s) => helpText(s, "https://app.test").split("\n"));
    for (const line of [...lines, ...pageText("security").split("\n"), ...pageText("changelog").split("\n")])
      if (/Google Analytics|Search Console|Adobe Analytics|Webflow|Google Docs|single sign-on/i.test(line)) expect(line).toMatch(/coming soon/i);
  });
  it("never promises a free plan, and describes the trial with the real numbers", () => {
    for (const text of [helpText("start", "https://app.test"), helpText("billing", "https://app.test"), legalText("terms"), readFileSync("extension/src/popup.ts", "utf8")])
      expect(text).not.toMatch(/free (account|forever|version|tier)|always free|(?<!no )free plan/i);
    expect(helpText("billing", "https://app.test")).toContain(`$${plan("starter").priceUsd} a month`);
    expect([plans.trialDays, plan("trial").prompts, plans.trialReminderDaysBefore, plan("trial").perplexityPerMonth]).toEqual([7, 10, 2, 1]);
  });
});
