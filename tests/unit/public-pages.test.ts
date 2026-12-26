import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LEGAL, legalText, pageText } from "@/lib/public-docs";
import { scrub } from "@/lib/scrub";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : [`${dir}/${f.name}`]));
describe("public pages", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("exist for every name in the footer, with every blank filled", () => {
    expect(readdirSync("docs/legal").sort()).toEqual(LEGAL.map(([s]) => `${s}.md`).sort());
    vi.stubEnv("LEGAL_ENTITY", "Example Ltd");
    for (const text of [...LEGAL.map(([s]) => legalText(s)), pageText("security"), pageText("changelog")]) expect(text).not.toMatch(/\{\{|undefined/);
    expect(legalText("terms")).toContain("run by Example Ltd");
  });
  it("shows a gap plainly until the company's details are set", () => {
    vi.stubEnv("LEGAL_ENTITY", "");
    expect(legalText("terms")).toContain("[company name]");
  });
  it("lists every cookie the app sets", () => {
    const names = files("src").flatMap((f) => [...readFileSync(f, "utf8").matchAll(/(?:cookies\(\)\)|store)\.set\(["`](\w+?)(?:_\$|["`])/g)].map((m) => m[1]));
    expect(names.length).toBeGreaterThanOrEqual(4);
    const notice = legalText("cookies");
    for (const n of new Set(names)) expect(notice).toContain(`\`${n}`);
  });
  it("claims no certificate, customer or rating we do not have", () => {
    for (const text of [...LEGAL.map(([s]) => legalText(s)), pageText("security"), pageText("changelog")])
      expect(text).not.toMatch(/SOC ?2|ISO ?27001|trusted by|\d+\+? customers|only platform|first platform/i);
  });
});
describe("error reports", () => {
  it("leave out email addresses, share links and keys", () => {
    const secret = "s_abcdefghijklmnop1234";
    const out = JSON.stringify(scrub({ message: `Mail to jo.bloggs@example.co.uk failed for /s/${secret}`, extra: { key: "alk_AbCdEf-1234567890_xyz" }, line: 12 }));
    expect(out).not.toMatch(/jo\.bloggs|abcdefgh|AbCdEf/);
    expect(JSON.parse(out).line).toBe(12);
  });
});
