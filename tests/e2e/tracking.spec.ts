import { expect, test } from "@playwright/test";
import { createBrand, signUp, startTrial, unique } from "./helpers";

test("a visitor's free check waits in their new account, and tracking shows first results", async ({ page }) => {
  test.setTimeout(150_000);
  const id = unique("fernbrook-");
  await page.goto("/check?utm_source=test");
  await page.getByLabel("Brand name").fill("Fernbrook Coffee");
  await page.getByLabel("Website").fill(`${id}.example`);
  await page.getByLabel("What do you sell?").fill("coffee subscriptions");
  await page.getByRole("button", { name: "Check my brand" }).click();
  await expect(page.getByText("Headline score")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("heading", { name: "Every answer" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Who AI named instead" })).toHaveCount(0);
  await page.getByRole("link", { name: "Create account" }).click();

  await page.waitForURL(/\/signup/);
  const started = Date.now();
  await signUp(page, `${id}@example.com`, page.url().replace(/^https?:\/\/[^/]+/, ""));
  await createBrand(page, "Fernbrook Coffee", `${id}.example`);
  await expect(page.getByRole("heading", { name: "Every answer" })).toBeVisible();
  await page.getByRole("link", { name: "Start free trial" }).click();
  await startTrial(page);
  await page.goto("/start");

  await expect(page.getByRole("heading", { name: "Check what we found" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel("Competitor name").first()).toHaveValue("Old Quay Roasters");
  await expect(page.getByLabel("Question")).toHaveCount(10);
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByText(/AI assistants named Fernbrook Coffee in \d+%/)).toBeVisible({ timeout: 60_000 });
  expect(Date.now() - started).toBeLessThan(120_000);

  const base = page.url().replace(/\?.*/, "");
  await page.goto(`${base}/prompts`);
  await expect(page.getByText("10 of 10 prompts in your plan")).toBeVisible();
  await page.getByRole("link", { name: "best decaf coffee beans uk" }).click();
  await expect(page.getByRole("heading", { name: "Recent answers" }).or(page.getByRole("table", { name: "Recent answers" }))).toBeVisible();
  await page.getByRole("link", { name: "Read", exact: true }).first().click();
  await expect(page.getByText("What it said")).toBeVisible();
  const image = await page.request.get(
    await page
      .getByRole("link", { name: "Download as image" })
      .getAttribute("href")
      .then((h) => h as string),
  );
  expect(image.headers()["content-type"]).toBe("image/png");

  // Over the plan's limit, and personal data, are both refused.
  await page.goto(`${base}/prompts/add`);
  await page.getByLabel("Prompts", { exact: true }).fill("one more question about coffee");
  await page.getByRole("button", { name: "Add prompts" }).click();
  await expect(page.getByText(/plan covers 10|10 prompts/).first()).toBeVisible();
  await page.getByLabel("Prompts", { exact: true }).fill("is jo.bloggs@example.com a good barista");
  await page.getByRole("button", { name: "Add prompts" }).click();
  await expect(page.getByText(/must not hold personal data/)).toBeVisible();

  for (const [path, heading] of [
    ["visibility", "Visibility"],
    ["visibility?view=compare", "Visibility"],
    ["visibility?view=topics", "Visibility"],
    ["sources", "Sources"],
    ["sources?view=gaps", "Sources"],
    ["answers", "Answers"],
    ["settings", "Settings"],
    ["settings/brands", "Brands and competitors"],
    ["prompts/ideas", "Prompt ideas"],
  ]) {
    await page.goto(`${base}/${path}`);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  }
});
