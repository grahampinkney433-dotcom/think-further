import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { MOCK } from "./helpers";

test("the extension checks the open page inside the browser", async () => {
  execFileSync("npx", ["tsx", "scripts/build-extension.ts", "--test"]);
  const dir = resolve(".tmp/extension-test");
  const browser = await chromium.launchPersistentContext("", { channel: "chromium", args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`] });
  try {
    const sent: string[] = [];
    browser.on("request", (r) => sent.push(r.url()));
    const page = await browser.newPage();
    await page.goto(`${MOCK}/site/fernbrook.example/subscriptions`);
    // Its ID is worked out from the folder it is loaded from.
    const list = await browser.newPage();
    await list.goto("chrome://extensions");
    const id = await list.evaluate(() => (globalThis as any).chrome.developerPrivate.getExtensionsInfo().then((x: { id: string }[]) => x[0].id));
    const popup = await browser.newPage();
    await popup.setViewportSize({ width: 380, height: 600 });
    await popup.goto(`chrome-extension://${id}/popup.html`);
    const tab = await popup.evaluate(async (at) => (await (globalThis as any).chrome.tabs.query({})).find((t: { url?: string }) => t.url?.startsWith(at)).id, MOCK);
    await popup.goto(`chrome-extension://${id}/popup.html?tab=${tab}`);
    await expect(popup.getByRole("heading", { level: 1 })).toHaveText(/Yes|Partly/);
    await expect(popup.getByText("out of 100")).toBeVisible();
    await popup.getByText("Who robots.txt lets in").click();
    await expect(popup.getByText("OAI-SearchBot")).toBeVisible();
    await popup.screenshot({ path: ".tmp/extension.png" });
    expect(sent.filter((u) => /^https?:/.test(u) && !u.startsWith(MOCK))).toEqual([]);
  } finally {
    await browser.close();
  }
});
