import { readdirSync, readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { contrast, isColour, readable, textOn } from "@/lib/colour";
import { HELP, helpFor, helpText } from "@/lib/help";
import { before as earlier } from "@/services/measure";
import { cleanEmails, lastPeriod } from "@/services/reports";

describe("report periods", () => {
  it("covers the last whole week or month", () => {
    expect(lastPeriod("weekly", "2026-06-01")).toEqual({ from: "2026-05-25", to: "2026-05-31" }); // a Monday
    expect(lastPeriod("weekly", "2026-05-31")).toEqual({ from: "2026-05-18", to: "2026-05-24" }); // a Sunday
    expect(lastPeriod("monthly", "2026-03-01")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(lastPeriod("monthly", "2027-01-15")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("compares with the days just before, or the same weekdays a year earlier", () => {
    expect(earlier({ from: "2026-05-25", to: "2026-05-31" })).toMatchObject({ from: "2026-05-18", to: "2026-05-24" });
    expect(earlier({ from: "2026-05-25", to: "2026-05-31", compare: "year" })).toMatchObject({ from: "2025-05-26", to: "2025-06-01" });
  });
  it("cleans a list of addresses", () => {
    expect(cleanEmails([" A@b.co ", "a@b.co", ""])).toEqual(["a@b.co"]);
    expect(() => cleanEmails(["a@b.co\nbcc:x@y.z"])).toThrow();
    expect(() => cleanEmails(Array.from({ length: 26 }, (_, i) => `a${i}@b.co`))).toThrow(/25/);
  });
});

describe("a customer's colours", () => {
  it("always leaves text readable", () => {
    for (const c of ["#FFEE00", "#3B2417", "#777777", "#FFFFFF", "#000000", "#CDF94E"]) {
      expect(contrast(c, textOn(c))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(readable(c), "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    }
    expect(isColour("red;background:url(x)")).toBe(false);
  });
});

describe("help pages", () => {
  const pages = HELP.flatMap((g) => g.pages.map(([slug]) => slug));
  it("exist for every name in the menu, and fill in every number", () => {
    expect(readdirSync("docs/help").sort()).toEqual(pages.map((s) => `${s}.md`).sort());
    for (const s of pages) expect(helpText(s, "https://app.test")).not.toMatch(/\{\{|undefined|app\.alugence\.ai/);
  });
  it("link only to pages that are there", () => {
    for (const s of pages) for (const [, to] of helpText(s, "").matchAll(/\]\(\/docs\/([\w-]+)\)/g)) expect(pages).toContain(to);
  });
  it("open at the right place", () => {
    expect(helpFor("/p/1/reports/2")).toBe("/docs/reports");
    expect(helpFor("/p/1/answers")).toBe("/docs/visibility");
    expect(helpFor("/p/1")).toBe("/docs/start");
    expect(helpFor("/o/1/billing")).toBe("/docs/billing");
  });
});

describe("the Looker Studio connector", () => {
  const chain = (extra: Record<string, unknown> = {}): any => new Proxy(extra, { get: (t, k: string) => (k in t ? t[k] : () => chain(t)) });
  const load = (answer: (path: string) => { status?: number; body: unknown }) => {
    const props = new Map<string, string>(),
      asked: { url: string; auth: string }[] = [];
    const made: { id: string; kind: string }[] = [];
    const field = (kind: string) => () => {
      const f = { id: "", kind };
      made.push(f);
      const self: any = new Proxy(
        {},
        {
          get: (_, k: string) => (id: string) => {
            if (k === "setId") f.id = id;
            return self;
          },
        },
      );
      return self;
    };
    const box = createContext({
      DataStudioApp: {
        createCommunityConnector: () => ({
          AuthType: { KEY: "KEY" },
          FieldType: {},
          AggregationType: {},
          getConfig: () => chain({ build: () => "config" }),
          getFields: () => ({ newMetric: field("metric"), newDimension: field("dimension"), forIds: (ids: string[]) => ({ build: () => ids }), build: () => made }),
          newAuthTypeResponse: () => chain(),
          newUserError: () => {
            const e = {
              text: "",
              setText: (t: string) => Object.assign(e, { text: t }),
              setDebugText: () => e,
              throwException: () => {
                throw new Error(e.text);
              },
            };
            return e;
          },
        }),
      },
      PropertiesService: {
        getUserProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v), deleteProperty: (k: string) => props.delete(k) }),
      },
      UrlFetchApp: {
        fetch: (url: string, o: { headers: { Authorization: string } }) => {
          asked.push({ url, auth: o.headers.Authorization });
          const a = answer(url);
          return { getResponseCode: () => a.status ?? 200, getContentText: () => JSON.stringify(a.body) };
        },
      },
    }) as any;
    runInContext(readFileSync("integrations/looker-studio/Code.gs", "utf8"), box);
    return { box, asked, made };
  };
  const columns = { day: "date", prompt: "text", mentions: "number", branded: "yesno" };
  it("keeps the key, reads every page and hands back the fields asked for", () => {
    const { box, asked, made } = load((url) =>
      url.endsWith("/projects")
        ? { body: { items: [] } }
        : { body: { columns, more: url.includes("offset=0"), rows: [{ day: "2026-05-01", prompt: url.includes("offset=0") ? "a" : null, mentions: 3, branded: false }] } },
    );
    expect(box.setCredentials({ key: " alk_1 " })).toEqual({ errorCode: "NONE" });
    expect(box.isAuthValid()).toBe(true);
    const r = box.getData({
      dateRange: { startDate: "2026-05-01", endDate: "2026-05-31" },
      configParams: { project: "p1", dataset: "daily_metrics" },
      fields: [{ name: "mentions" }, { name: "day" }, { name: "prompt" }],
    });
    expect(JSON.parse(JSON.stringify(r.rows))).toEqual([{ values: [3, "20260501", "a"] }, { values: [3, "20260501", ""] }]);
    expect(asked.at(-1)).toEqual({ url: "https://app.alugence.ai/api/v1/projects/p1/export?dataset=daily_metrics&from=2026-05-01&to=2026-05-31&offset=5000&limit=5000", auth: "Bearer alk_1" });
    made.length = 0;
    box.getSchema({ configParams: { project: "p1", dataset: "daily_metrics" } });
    expect(made).toEqual([
      { id: "day", kind: "dimension" },
      { id: "prompt", kind: "dimension" },
      { id: "mentions", kind: "metric" },
      { id: "branded", kind: "dimension" },
    ]);
  });
  it("refuses a bad key, and passes on our own message", () => {
    const { box } = load(() => ({ status: 429, body: { error: { message: "Your plan includes 2,000 API calls a day." } } }));
    expect(box.setCredentials({ key: "nope" })).toEqual({ errorCode: "INVALID_CREDENTIALS" });
    expect(() => box.getSchema({ configParams: { project: "p1", dataset: "prompts" } })).toThrow(/2,000 API calls/);
  });
});
