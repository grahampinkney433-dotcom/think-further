import { expect, type Page, test } from "@playwright/test";
import { createBrand, MOCK, signUp, startTrial, unique } from "./helpers";

async function ready(page: Page, name: string): Promise<{ base: string; site: string }> {
  const id = unique(name);
  const site = `${id}.example`;
  await signUp(page, `${id}@example.com`);
  await createBrand(page, "Fernbrook Coffee", site);
  await startTrial(page);
  await page.goto("/start");
  await page.getByRole("button", { name: "Start tracking" }).click({ timeout: 25_000 });
  await expect(page.getByText(/AI assistants named Fernbrook Coffee in \d+%/)).toBeVisible({ timeout: 60_000 });
  const base = page.url().replace(/\?.*/, "");
  // The trial's ten places are full after setup, so free three.
  await page.goto(`${base}/prompts`);
  for (const box of (await page.getByRole("checkbox", { name: /^Tick / }).all()).slice(1, 4)) await box.check();
  await page.getByLabel("What to do with the ticked prompts").selectOption("pause");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("7 of 10 prompts in your plan")).toBeVisible();
  return { base, site };
}

test("the assistant answers from real numbers and changes nothing without a yes", async ({ page }) => {
  test.setTimeout(150_000);
  const { base } = await ready(page, "fernbrook-ask");
  await page.goto(`${base}/assistant`);
  await page.getByLabel("Your question").fill("How often are we named?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const chat = page.getByRole("list", { name: "Conversation" });
  await expect(chat.getByText(/\d+%/).first()).toBeVisible({ timeout: 30_000 });
  await chat.getByText(/What it looked up/).click();
  await page.getByLabel("Your reply").fill("Please track a question about gifts");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(chat.getByText("Suggested change")).toBeVisible({ timeout: 30_000 });
  const tracked = async () => {
    const other = await page.context().newPage();
    await other.goto(`${base}/prompts`);
    const n = Number((await other.getByText(/\d+ of \d+ prompts in your plan/).textContent())?.match(/\d+/)?.[0]);
    await other.close();
    return n;
  };
  const before = await tracked();
  await chat.getByRole("button", { name: "Approve" }).click();
  await expect(chat.getByText("Done. You approved that change.")).toBeVisible();
  expect(await tracked()).toBeGreaterThan(before);

  // A job that waits for a person.
  await page.goto(`${base}/actions/workflows/new`);
  await page.getByLabel("Name").fill("Tidy a page");
  await page.getByRole("button", { name: /^\+ Write or reshape text/ }).click();
  await page.getByLabel("What to write").fill("One line about our coffee.");
  await page.getByRole("button", { name: /^\+ Wait for approval/ }).click();
  await page.getByRole("button", { name: /^\+ Add a task/ }).click();
  await page.getByLabel("Task", { exact: true }).fill("Put the new line on the home page");
  await page.getByRole("button", { name: "Save workflow" }).click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.goto(`${base}/actions/reviews`);
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole("listitem").filter({ hasText: "Tidy a page" }).first()).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 40_000 });
  await page.goto(`${base}/actions?view=tasks`);
  await expect(page.getByText("Put the new line on the home page")).toHaveCount(0);
  await page.goto(`${base}/actions/reviews`);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(async () => {
    await page.goto(`${base}/actions?view=tasks`);
    await expect(page.getByText("Put the new line on the home page").first()).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 40_000 });
});

test("a cleaner page goes to AI crawlers only while it matches, and personas and research add prompts", async ({ page, request }) => {
  test.setTimeout(150_000);
  const { base, site } = await ready(page, "fernbrook-edge");
  await page.goto(`${base}/site?view=edge`);
  await page.getByLabel("Page address").fill(`https://${site}/subscriptions`);
  await page.getByRole("button", { name: "Make a preview" }).click();
  await expect(page.getByText(/of the wording matches/)).toBeVisible({ timeout: 20_000 });
  const pages = page.locator("section", { has: page.getByRole("heading", { name: "Your pages" }) });
  const row = pages.getByRole("row", { name: /subscriptions/ });
  await row.getByRole("button").click();
  await expect(row).toContainText("Live");
  await page.getByRole("button", { name: "Make a key" }).click();
  await expect(page.getByText("Copy this now.")).toBeVisible();
  const key = await page
    .locator("div", { hasText: /^Copy this now/ })
    .locator("code")
    .textContent();
  const ask = (token: string) => request.get(`/api/edge?url=${encodeURIComponent(`https://${site}/subscriptions`)}`, { headers: { authorization: `Bearer ${token}` } });
  expect((await ask("wrong")).status()).toBe(204);
  const copy = await ask(key ?? "");
  expect(copy.status()).toBe(200);
  expect(await copy.text()).not.toContain("<script");

  // The page changes, so putting the old copy live again is refused.
  await row.getByRole("button").click();
  await expect(row).not.toContainText("Live");
  expect((await ask(key ?? "")).status()).toBe(204);
  await fetch(`${MOCK}/_page`, {
    method: "POST",
    body: JSON.stringify({ at: `${site}/subscriptions`, html: "<html><head><title>Closed</title></head><body><main><h1>We have closed</h1><p>No more plans.</p></main></body></html>" }),
  });
  await row.getByRole("button").click();
  await expect(page.getByText(/changed since/).first()).toBeVisible();

  await page.goto(`${base}/prompts/personas`);
  await page.getByLabel("Name").fill("Office manager");
  await page.getByLabel("What they say before the question").fill("I buy coffee for an office of 12.");
  await page.getByRole("button", { name: "Save persona" }).click();
  await page.getByText("Ask your prompts as this persona").click();
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Add them" }).click();
  await expect(page.getByText(/added/i).first()).toBeVisible();

  await page.goto(`${base}/prompts/research`);
  await page.getByLabel("Brand, website or topic").fill("coffee");
  await page.getByRole("button", { name: "Look it up" }).click();
  await expect(page.getByRole("heading", { name: "The questions" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Tracked", { exact: true }).first()).toBeVisible();
  await page
    .getByRole("checkbox", { name: /^Tick / })
    .first()
    .check();
  await page.getByRole("button", { name: "Track ticked" }).click();
  await expect(page.getByText(/^1 prompt added/)).toBeVisible();

  await page.goto(`${base}/visibility?view=industry`);
  await page.getByLabel("Your industry").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Join" }).click();
  await expect(page.getByText(/You have joined/)).toBeVisible();
  await page.goto(`${base}/products?view=agents`);
  await expect(page.getByRole("heading", { name: "Products", exact: true })).toBeVisible();
});
