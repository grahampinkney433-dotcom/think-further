import { expect, test } from "@playwright/test";
import { createBrand, linkIn, mailTo, signUp, startTrial, unique } from "./helpers";

test("a dashboard is built, shared with a password and switched off, and a branded report arrives by email", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const id = unique("fernbrook-report");
  await signUp(page, `${id}@example.com`);
  await createBrand(page, "Fernbrook Coffee", `${id}.example`);
  await startTrial(page);
  await page.goto("/start");
  await page.getByRole("button", { name: "Start tracking" }).click({ timeout: 25_000 });
  await expect(page.getByText(/AI assistants named Fernbrook Coffee in \d+%/)).toBeVisible({ timeout: 60_000 });
  const base = page.url().replace(/\?.*/, "");
  const tidy = page.locator("section", { has: page.getByRole("heading", { name: "Get set up" }) });
  await expect(tidy.getByText("Choose the questions to track")).toBeVisible();

  // Our look.
  await page.goto(`${base}/settings/branding`);
  await page.getByLabel("Main colour").fill("#3B2417");
  await page.getByLabel("Font for headings").selectOption("Lora");
  await page.getByLabel("Sender name").fill("Acme Agency");
  await page.getByLabel("Logo", { exact: true }).setInputFiles("public/brand/icon-192.png");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("img[src^='data:image/png']").first()).toBeVisible();

  // Build and change a dashboard.
  await page.goto(`${base}/reports`);
  await page.getByLabel("Name").fill("Board pack");
  await page.getByLabel("Start from").selectOption("overview");
  await page.getByRole("button", { name: "Make dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Board pack" })).toBeVisible();
  await expect(page.getByText("Alugence Score").first()).toBeVisible();
  await page.getByRole("link", { name: "Change layout" }).click();
  await page
    .getByRole("button", { name: /Your own words|own words|Text/i })
    .first()
    .click();
  const words = page.getByRole("listitem").filter({ has: page.getByLabel("Heading") });
  await words.getByLabel("Heading").fill("A note from us");
  await words.getByLabel("Your words").fill("We start with the subscriptions page.");
  for (let i = 0; i < 3; i++) await words.getByRole("button", { name: /up$/ }).click();
  await page.getByRole("button", { name: "Save dashboard" }).click();
  await expect(page.getByRole("heading", { name: "A note from us" })).toBeVisible();

  // Share it.
  await page.getByLabel("Who is it for?").fill("The board");
  await page.getByLabel("Password").fill("open-sesame");
  await page.getByRole("button", { name: "Make a link" }).click();
  const url = (await page.locator("code").filter({ hasText: "/s/s_" }).textContent()) as string;
  const guest = await (await browser.newContext()).newPage();
  const shared = await guest.goto(url);
  expect(shared?.headers()["x-frame-options"]).toBe("DENY");
  await expect(guest.locator("meta[name=robots]").first()).toHaveAttribute("content", /noindex/);
  await expect(guest.getByText("We start with the subscriptions page.")).toHaveCount(0);
  await guest.getByLabel("Password").fill("wrong-one");
  await guest.getByRole("button", { name: "Open the report" }).click();
  await expect(guest.getByText("That password is not right.")).toBeVisible();
  await guest.getByLabel("Password").fill("open-sesame");
  await guest.getByRole("button", { name: "Open the report" }).click();
  await expect(guest.getByRole("heading", { name: "Board pack" })).toBeVisible();
  await expect(guest.getByText("We start with the subscriptions page.")).toBeVisible();
  await expect(guest.getByText("Powered by Alugence")).toBeVisible();
  await expect(guest.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await page.reload();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Switch off" }).click();
  await expect(page.getByRole("row", { name: /The board/ })).toHaveCount(0);
  await guest.reload();
  await expect(guest.getByRole("heading", { name: "This link does not work" })).toBeVisible();

  // Email a report.
  await page.goto(`${base}/reports?view=reports`);
  const form = page.locator("section", { has: page.getByRole("heading", { name: "Set up a report" }) }).last();
  await form.getByLabel("Send to").fill(`client-${id}@example.com`);
  await form.getByRole("button", { name: "Set up this report" }).click();
  const send = page.getByRole("button", { name: "Send now" });
  page.once("dialog", (d) => d.accept());
  await send.click();
  await expect(page.getByText(/Sent to 1/)).toBeVisible({ timeout: 20_000 });
  const mail = await mailTo(`client-${id}@example.com`, /AI visibility report/);
  expect(mail.html).toContain("/api/logo/");
  const stop = await (await browser.newContext()).newPage();
  await stop.goto(linkIn(mail, "/unsubscribe"));
  await stop.getByRole("button", { name: "Yes, stop them" }).click();
  await expect(stop.getByText(/You will not get/)).toBeVisible();

  // Save a view, download a table, read the help.
  await page.goto(`${base}/visibility?range=90`);
  await page.getByText("Save this view").click();
  await page.getByLabel("Name for this view").fill("Last quarter");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("link", { name: "Last quarter" })).toBeVisible();
  await page.goto(`${base}/reports?view=download`);
  const file = page.waitForEvent("download");
  await page.getByRole("link", { name: "Prompts, last 28 days, CSV" }).click();
  expect((await file).suggestedFilename()).toMatch(/\.csv$/);
  await page.getByRole("link", { name: "Help with this page" }).click();
  await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
});
