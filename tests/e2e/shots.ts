/** Takes screenshots of the demo workspace, or of any path, for a person to look at.
 *  npx tsx tests/e2e/shots.ts "visibility,sources?view=gaps" [width] [light|dark]   Paths starting with / are used as they are. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { closeDb, db } from "../../src/lib/db";
import { signUp, unique } from "./helpers";

process.loadEnvFile(".env.local");
const [paths = "", width = "1280", theme = "light"] = process.argv.slice(2);
const [demo] = await db()`select p.id from projects p join organisations o on o.id = p.organisation_id where o.is_demo`;
await closeDb();
const STATE = ".tmp/shots-state.json";
const browser = await chromium.launch();
if (!existsSync(STATE)) {
  const page = await (await browser.newContext({ baseURL: "http://localhost:3000" })).newPage();
  await signUp(page, `${unique("viewer")}@example.com`);
  writeFileSync(STATE, JSON.stringify(await page.context().storageState()));
}
const context = await browser.newContext({
  baseURL: "http://localhost:3000",
  viewport: { width: Number(width), height: 900 },
  colorScheme: theme as "light",
  storageState: JSON.parse(readFileSync(STATE, "utf8")),
});
await Promise.all(
  paths.split(",").map(async (p) => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    const start = Date.now();
    const r = await page.goto(p.startsWith("/") ? p : `/p/${demo.id}/${p}`);
    const ms = Date.now() - start;
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const name = `${(p || "home").replace(/\W+/g, "-").replace(/^-|-$/g, "")}-${width}-${theme}`;
    await page.screenshot({ path: `.tmp/${name}.png`, fullPage: true });
    console.log(`${r?.status()} ${ms}ms ${name}${wide > 0 ? ` OVERFLOWS by ${wide}px` : ""}${errors.length ? ` ERRORS: ${errors.join(" | ").slice(0, 300)}` : ""}`);
  }),
);
await browser.close();
