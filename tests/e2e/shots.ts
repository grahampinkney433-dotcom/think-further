/** Takes screenshots for a person to look at. Run with: npx tsx tests/e2e/shots.ts <path> [name] */
import { chromium } from "@playwright/test";

const [path, name = "page", width = "1280"] = process.argv.slice(2);
const browser = await chromium.launch();
await Promise.all(
  (["light", "dark"] as const).map(async (theme) => {
    const context = await browser.newContext({ viewport: { width: Number(width), height: 900 }, colorScheme: theme });
    const page = await context.newPage();
    await page.goto(`http://localhost:3000${path}`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (wide > 0) console.log(`${path} (${theme}) overflows by ${wide}px`);
    await page.screenshot({ path: `.tmp/${name}-${theme}.png`, fullPage: true });
  }),
);
await browser.close();
