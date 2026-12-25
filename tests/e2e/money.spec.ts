import { expect, test } from "@playwright/test";
import { createBrand, signUp, startTrial, unique } from "./helpers";

test("connect a shop and analytics, see AI revenue with its evidence, and join a visit to a survey answer", async ({ page, context }) => {
  test.setTimeout(120_000);
  const id = unique("fernbrook-");
  await signUp(page, `${id}@example.com`);
  await createBrand(page, "Fernbrook Coffee", `${id}.example`);
  await startTrial(page);
  await page.goto("/start");
  await page.waitForURL(/\/p\/[^/]+\/setup/);
  const base = page.url().replace(/\/setup.*/, "");

  await page.goto(`${base}/settings/integrations`);
  const card = (name: string) =>
    page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name, exact: true, level: 2 }) })
      .last(); // prettier-ignore
  await card("Shopify").getByLabel("Shop address").fill("fernbrook-shop.example");
  await card("Shopify").getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText("The first import has started")).toBeVisible();
  await page.getByRole("link", { name: "Connect Google Analytics" }).click();
  await expect(page.getByText("Choose which account to use")).toBeVisible();
  await card("Google Analytics").getByLabel("Account").selectOption({ label: "Main site (Fernbrook)" });
  await card("Google Analytics").getByRole("button", { name: "Use this account" }).click();
  await expect(card("Google Analytics").getByText("Connected")).toBeVisible();

  await expect(async () => {
    await page.goto(`${base}/revenue`);
    await expect(page.getByText("AI orders, by evidence")).toBeVisible({ timeout: 1000 });
    await expect(page.getByText("Visits from AI assistants")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 40_000 });
  await expect(page.getByText("Google Analytics counts clicks from Google's AI Overviews and AI Mode as Organic Search")).toBeVisible();
  for (const [tab, seen] of [
    ["Quality", "Are AI customers any good?"],
    ["Worth of each prompt", "These are estimates"],
    ["Check the totals", "Channels add up?"],
    ["How we count", "Which visit gets the credit?"],
  ]) {
    await page.getByRole("link", { name: tab }).click();
    await expect(page.getByText(seen).first()).toBeVisible();
  }
  await page.getByLabel("Days a visit can count for").fill("60");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  // The script on the customer's own site.
  await page.goto(`${base}/settings/integrations`);
  const tag = (await page.locator("pre", { hasText: "t.js" }).innerText()).replace("async ", "");
  await context.grantPermissions(["local-network-access"]); // only because this test's app is on localhost
  const shop = await context.newPage();
  await shop.route(`https://${id}.example/**`, (r) =>
    r.fulfill({ contentType: "text/html", body: `<title>Thanks</title><form data-alugence></form><div data-alugence-question data-kind="order" data-record="A1"></div>${tag}` }),
  );
  await shop.goto(`https://${id}.example/thanks?utm_source=chatgpt.com`);
  await expect(shop.locator('input[name="alugence_ref"]')).toHaveValue(/^[\w-]{24}$/);
  expect(await shop.evaluate(() => [document.cookie, localStorage.length])).toEqual(["", 0]);
  await shop.getByLabel("How did you hear about us?").selectOption("ChatGPT");
  await shop.getByRole("button", { name: "Send" }).click();
  await expect(shop.getByText("Thank you.")).toBeVisible();
  await shop.evaluate(() => (window as unknown as { alugence: { consent: (v: boolean) => void } }).alugence.consent(true));
  expect(await shop.evaluate(() => localStorage.length)).toBe(1);
  await expect(async () => {
    await page.goto(`${base}/revenue`);
    await expect(page.getByText("1 of 1 answer named an AI assistant")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
});
