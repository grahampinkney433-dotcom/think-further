import { expect, test } from "@playwright/test";
import { createBrand, MOCK, signUp, startTrial, unique } from "./helpers";

test("a problem is found, fixed and checked, and a page is written, approved and sent", async ({ page }) => {
  test.setTimeout(170_000);
  const id = unique("fernbrook-act");
  const site = `${id}.example`;
  await signUp(page, `${id}@example.com`);
  await createBrand(page, "Fernbrook Coffee", site);
  await startTrial(page);
  await page.goto("/start");
  await page.getByRole("button", { name: "Start tracking" }).click({ timeout: 25_000 });
  await expect(page.getByText(/AI assistants named Fernbrook Coffee in \d+%/)).toBeVisible({ timeout: 60_000 });
  const base = page.url().replace(/\?.*/, "");

  // Find it.
  await page.goto(`${base}/site`);
  await page.getByRole("button", { name: "Check my site" }).click();
  await expect(page.getByText("The check has started")).toBeVisible();
  const about = page.locator("#i-description");
  await expect(about.getByRole("heading", { name: "No clear page summary" })).toBeVisible({ timeout: 45_000 });
  await about.locator("summary").click();
  const row = about.getByRole("listitem").filter({ hasText: "/about" });
  await row.getByRole("button", { name: "Check my fix" }).click();
  await expect(page.getByText(/Not fixed yet/)).toBeVisible();
  await row.getByRole("button", { name: "Add to tasks" }).click();
  await expect(page.getByText("Added to your tasks.")).toBeVisible();

  // Fix it, then finish the task. The page is read again before the task can close.
  const task = page.getByRole("listitem").filter({ hasText: "No clear page summary" });
  await page.goto(`${base}/actions?view=tasks`);
  await task.locator("summary").click();
  await task.getByRole("button", { name: "Mark as done" }).click();
  await expect(page.getByText(/not fixed|still/i).first()).toBeVisible();
  const html = `<!doctype html><html lang="en-GB"><head><title>About Fernbrook Coffee and our small roastery</title><meta name="description" content="Fernbrook Coffee is a small roastery in Yorkshire that roasts to order and posts coffee within a day."></head><body><main><h1>About Fernbrook</h1><p>A small roastery.</p></main></body></html>`;
  await fetch(`${MOCK}/_page`, { method: "POST", body: JSON.stringify({ at: `${site}/about`, html }) });
  await task.getByRole("button", { name: "Mark as done" }).click();
  await expect(page.locator("section", { has: page.getByRole("heading", { name: "Done (1)" }) }).getByText(/No clear page summary/)).toBeVisible();
  await page.goto(`${base}/site?show=fixed`);
  await expect(page.locator("#i-description")).toBeVisible();

  // Who can get in.
  await page.goto(`${base}/site?view=access`);
  await page.getByRole("button", { name: /^Check (now|again)$/ }).click();
  await expect(page.getByRole("row", { name: /CCBot/ })).toContainText("Kept out by robots.txt", { timeout: 30_000 });

  // Facts first, then write, correct, approve.
  await page.goto(`${base}/settings/facts`);
  await page.getByLabel("About").fill("Monthly subscription");
  await page.getByLabel("The truth").fill("£17 a month for 500g");
  await page.getByRole("button", { name: "Add fact" }).click();
  await expect(page.getByText("£17 a month for 500g").first()).toBeVisible();
  await page.goto(`${base}/content/new?kind=article`);
  await page
    .getByRole("checkbox", { name: /subscription/ })
    .first()
    .check();
  await page.getByRole("button", { name: "Write it" }).click();
  await expect(page.getByRole("heading", { name: "Content score" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Fill in: /).first()).toBeVisible();
  const text = page.getByLabel("Text", { exact: true });
  await text.fill((await text.inputValue()).replace(/\[ADD:[^\]]*\]/g, "the next day"));
  await expect(page.getByText("You have changes that are not saved.")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Fill in: /)).toHaveCount(0);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/Approved by Test Person/)).toBeVisible();

  // Every other view opens.
  for (const path of [
    "actions",
    "actions?view=wrong",
    "actions?view=outreach",
    "actions?view=changes",
    "content",
    "site?view=pages",
    "site?view=bots",
    "site?view=code",
    "visibility?view=perception",
  ]) {
    const r = await page.goto(`${base}/${path}`);
    expect(r?.status(), path).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});
