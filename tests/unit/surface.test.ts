import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Everything a stranger can call. Adding to these lists is a decision: say here how each one protects itself. */
const OPEN_ACTIONS: Record<string, string> = {
  signIn: "limited by address and network",
  signUp: "limited by network",
  startTrialSignup: "limited by network, same reply either way",
  signInWithGoogle: "hands over to Google",
  signInWithSso: "limited by network",
  forgot: "limited by address, same reply either way",
  signOut: "own session only",
  setTheme: "a cookie",
  unlock: "password and rate limit",
  stopEmails: "signed link",
  runCheck: "Turnstile and rate limits",
};
const OPEN_ROUTES: Record<string, string> = {
  "api/collect": "public site key, own origins, rate limits",
  "api/downloads/[file]": "fixed list of public files",
  "api/edge": "customer's crawler key",
  "api/export/data/[projectId]": "passes to the checked route",
  "api/health": "no private facts",
  "api/inngest": "signature checked by the Inngest SDK",
  "api/logo/[projectId]": "secret in the address",
  "api/logs": "customer's log key",
  "api/mcp": "API key",
  "api/v1/[...path]": "API key",
  "api/v1/openapi.json": "a description of the API",
  "api/v1/snapshots": "website's key",
  "api/v1/snapshots/[token]": "secret in the address, short result only",
  "api/webhooks/shopify": "signature",
  "api/webhooks/stripe": "signature",
  "auth/callback": "one-time code",
  "auth/confirm": "one-time code",
  "t.js": "public script",
};
const files = (dir: string, name: RegExp): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`, name) : name.test(f.name) ? [`${dir}/${f.name}`] : []));
const CHECKED = /require(User|Project|Org|PlatformAdmin)\(|\b(ctxOf|projectOf|orgOf)\(/;

describe("what a stranger can reach", () => {
  it("every action checks who is asking, unless it is listed as open", () => {
    const open: string[] = [];
    for (const f of files("src/app/actions", /\.ts$/))
      for (const part of readFileSync(f, "utf8")
        .split(/(?=^export async function )/m)
        .slice(1))
        if (!CHECKED.test(part)) open.push(part.match(/function (\w+)/)?.[1] as string);
    expect(open.sort()).toEqual(Object.keys(OPEN_ACTIONS).sort());
  });
  it("every route checks who is asking, unless it is listed as open", () => {
    const open = files("src/app", /^route\.ts$/)
      .filter((f) => !CHECKED.test(readFileSync(f, "utf8")))
      .map((f) => f.replace("src/app/", "").replace("/route.ts", ""));
    expect(open.sort()).toEqual(Object.keys(OPEN_ROUTES).sort());
  });
  it("every page inside a workspace checks who is asking", () => {
    for (const f of [...files("src/app/p", /^(page|layout)\.tsx$/), ...files("src/app/o", /^(page|layout)\.tsx$/), ...files("src/app/admin", /^page\.tsx$/)])
      expect(readFileSync(f, "utf8"), f).toMatch(/require(Project|Org|PlatformAdmin)\(/);
  });
  it("only one file may fetch an address that a customer typed", () => {
    const users = files("src", /\.tsx?$/).filter((f) => /from "undici"|node:https?"/.test(readFileSync(f, "utf8")));
    expect(users).toEqual(["src/lib/net.ts"]);
  });
});
