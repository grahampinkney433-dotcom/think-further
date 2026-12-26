import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hiddenShare, judge } from "../../extension/src/citable";
import { FERNBROOK } from "../mocks/sites";

const page = (body: string, status = 200) => ({ status, headers: new Headers(), body, ms: 80, redirected: false });
const url = "https://fernbrook.example/subscriptions";
const seen = FERNBROOK["/subscriptions"].replace(/<[^>]+>/g, " ");
describe("the browser extension", () => {
  it("says yes to a clear page", () => {
    const v = judge({ url, page: page(FERNBROOK["/subscriptions"]), robots: "User-agent: *\nAllow: /", seen });
    expect(v).toMatchObject({ word: "yes" });
    expect(v.bots.every((b) => b.allowed)).toBe(true);
  });
  it("says no when a search crawler is kept out, and names it", () => {
    const v = judge({ url, page: page(FERNBROOK["/subscriptions"]), robots: "User-agent: OAI-SearchBot\nDisallow: /", seen });
    expect(v.word).toBe("no");
    expect(v.bots.filter((b) => !b.allowed).map((b) => b.name)).toEqual(["OAI-SearchBot"]);
  });
  it("says so when the words only appear after scripts run", () => {
    const v = judge({ url, page: page('<html><head><title>Coffee subscriptions by post</title></head><body><div id="root"></div></body></html>'), robots: null, seen });
    expect(v.word).not.toBe("yes");
    expect(v.hidden).toBeGreaterThan(0.8);
    expect(hiddenShare("too short", "")).toBeNull();
  });
  it("handles a page that does not load", () => {
    expect(judge({ url, page: page("", 503), robots: null, seen: "" }).word).toBe("no");
  });
  it("asks for nothing beyond the page the button is pressed on", () => {
    const m = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
    expect(m.permissions).toEqual(["activeTab", "scripting"]);
    expect(m.host_permissions).toBeUndefined();
  });
});
