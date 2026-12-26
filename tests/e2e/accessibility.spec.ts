import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { closeDb, db } from "../../src/lib/db";
import { createBrand, signUp, startTrial, unique } from "./helpers";

process.loadEnvFile(".env.local");
/** WCAG 2.2 A and AA rules, on every kind of screen, in both themes, on a phone and a desktop. */
const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const PUBLIC = ["/login", "/signup", "/forgot", "/check", "/docs", "/docs/methodology", "/legal/terms", "/legal/sub-processors", "/security", "/status", "/changelog", "/styleguide"];
const DEMO = [
  "",
  "visibility",
  "answers",
  "prompts",
  "prompts/personas",
  "sources",
  "revenue",
  "actions",
  "actions/workflows",
  "actions/reviews",
  "content",
  "site",
  "products",
  "products?view=wrong",
  "products?view=agents",
  "products?view=ads",
  "reports",
  "assistant",
]; // prettier-ignore
const OWNER = [
  "",
  "prompts/add",
  "prompts/ideas",
  "prompts/research",
  "content/new",
  "site",
  "reports",
  "settings",
  "settings/branding",
  "settings/brands",
  "settings/customers",
  "settings/facts",
  "settings/integrations",
  "assistant",
];
const ORG = ["overview", "billing", "team", "settings", "activity"];

async function faults(browser: Browser, state: Awaited<ReturnType<ReturnType<Page["context"]>["storageState"]>> | undefined, paths: string[]): Promise<string[]> {
  const out: string[] = [];
  const looks = [
    { colorScheme: "light" as const, viewport: { width: 1280, height: 900 } },
    { colorScheme: "dark" as const, viewport: { width: 390, height: 844 } },
  ];
  for (const look of looks) {
    const context = await browser.newContext({ baseURL: "http://localhost:3000", storageState: state, ...look });
    const queue = [...paths];
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        const page = await context.newPage();
        for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
          const at = `${path} (${look.colorScheme}, ${look.viewport.width})`;
          const r = await page.goto(path);
          if ((r?.status() ?? 0) >= 400) out.push(`${at}: status ${r?.status()}`);
          const { violations } = await new AxeBuilder({ page }).withTags(RULES).analyze();
          for (const v of violations) out.push(`${at}: ${v.id} ×${v.nodes.length} ${v.nodes[0].target.join(" ")} ${v.nodes[0].html.slice(0, 140)} ${(v.nodes[0].any[0]?.message ?? "").slice(0, 160)}`);
          if (await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) out.push(`${at}: scrolls sideways`);
        }
      }),
    );
    await context.close();
  }
  return out;
}
test.describe("accessibility", () => {
  test.setTimeout(240_000);
  test("public pages", async ({ browser }) => {
    expect(await faults(browser, undefined, PUBLIC)).toEqual([]);
  });
  test("a full workspace", async ({ browser, page }) => {
    const [demo] = await db()`select p.id from projects p join organisations o on o.id = p.organisation_id where o.is_demo`;
    await signUp(page, `${unique("axe")}@example.com`);
    const paths = DEMO.map((p) => `/p/${demo.id}/${p}`);
    expect(await faults(browser, await page.context().storageState(), ["/account", ...paths])).toEqual([]);
  });
  test("the screens only an owner sees", async ({ browser, page }) => {
    const name = unique("axeowner");
    await signUp(page, `${name}@example.com`);
    await createBrand(page, "Fernbrook Coffee", `${name}.example`);
    await startTrial(page);
    await page.goto("/start");
    await page.waitForURL(/\/p\//);
    const id = page.url().match(/\/p\/([\w-]+)/)?.[1];
    const [p] = await db()`select organisation_id as org from projects where id = ${id as string}`;
    expect(await faults(browser, await page.context().storageState(), [...OWNER.map((x) => `/p/${id}/${x}`), ...ORG.map((x) => `/o/${p.org}/${x}`)])).toEqual([]);
  });
  test("works from the keyboard alone", async ({ page }) => {
    await page.goto("/login");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: /skip/i })).toBeFocused();
    await page.keyboard.press("Enter");
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      const el = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement;
        const s = getComputedStyle(e);
        return { name: e.getAttribute("name") ?? e.textContent ?? "", ring: s.outlineStyle !== "none" || s.boxShadow !== "none" };
      });
      expect(el.ring, `${el.name} shows no focus ring`).toBe(true);
      order.push(el.name);
    }
    expect(order.join("|")).toMatch(/email.*password/i);
  });
});
test.afterAll(() => closeDb());
