import { expect, test } from "@playwright/test";
import { createBrand, linkIn, MOCK, mailTo, PASSWORD, signUp, startTrial, unique } from "./helpers";

test("a new customer signs up, starts a trial, pays, fails a payment and cancels", async ({ page }) => {
  const id = unique("acme");
  const email = `${id}@example.com`;
  await signUp(page, email, "/signup?plan=starter&utm_source=site");
  await createBrand(page, "Acme Coffee", `${id}.example`);

  // Before a trial: billing yes, features no.
  await expect(page.getByRole("heading", { name: "Start your 7-day free trial" })).toBeVisible();
  await expect(page.getByText(/pay nothing today\. On \d+ \w+ \d{4} it becomes the Starter plan and we take \$10 plus any VAT/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Choose (Growth|Agency)/ })).toHaveCount(2);
  const orgId = page.url().match(/\/o\/([0-9a-f-]+)/)?.[1] as string;
  await page.getByRole("button", { name: "Start free trial" }).first().click();
  await expect(page.locator("#terms")).toContainText(/we take \$10 plus any VAT or sales tax/);
  await page.goto("/start");
  await expect(page.getByRole("heading", { name: "Start your trial to see this" })).toBeVisible();

  await page.goto(`/o/${orgId}/billing`);
  await startTrial(page);
  await expect(page.getByText("Free trial").first()).toBeVisible();

  const subs = async () => (await (await fetch(`${MOCK}/_stripe/subs`)).json()) as { id: string; metadata: { organisation_id: string } }[];
  const sub = (await subs()).find((s) => s.metadata.organisation_id === orgId);
  const move = (to: string) => fetch(`${MOCK}/_stripe/move`, { method: "POST", body: JSON.stringify({ id: sub?.id, to }) });
  await move("active");
  await page.goto(`/o/${orgId}/billing`);
  await expect(page.getByText("Starter plan")).toBeVisible();
  await move("past_due");
  await page.reload();
  await expect(page.getByText("Payment failed").first()).toBeVisible();
  await expect(page.getByText(/Your last payment failed/).first()).toBeVisible();
  await move("active");
  await page.reload();
  await page.getByRole("button", { name: "Cancel plan" }).click();
  await expect(page.getByText(/Cancelled\. You have access until/)).toBeVisible();
  await page.getByRole("button", { name: "Keep my plan" }).click();
  await expect(page.getByText(/Renews on/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel plan" }).click();
  await move("canceled");
  await page.goto("/start");
  await expect(page.getByRole("heading", { name: "Choose a plan to see this" })).toBeVisible();
});

test("an email is kept before the card, consent starts empty, and only staff can see the list", async ({ page, browser }) => {
  const id = unique("lead");
  const email = `${id}@example.com`;
  await page.goto("/signup?utm_campaign=spring");
  await expect(page.getByLabel(/Email me tips/)).not.toBeChecked();
  await page.getByLabel("Work email").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Your name")).toBeVisible();
  await expect(page.getByLabel("Work email")).toHaveValue(email);
  expect(page.url()).not.toContain(id); // an address never goes in a link
  await page.goto("/signup"); // someone who left and came back
  await expect(page.getByLabel("Work email")).toHaveValue(email);

  const staff = await (await browser.newContext()).newPage();
  await staff.goto("/login");
  await staff.getByLabel("Email", { exact: true }).fill("admin@example.com");
  await staff.getByLabel("Password").fill(PASSWORD);
  await staff.getByRole("button", { name: "Log in" }).click();
  if (
    await staff
      .getByText("do not match")
      .waitFor({ timeout: 3000 })
      .then(() => true)
      .catch(() => false)
  )
    await signUp(staff, "admin@example.com");
  else await staff.waitForURL((u) => !u.pathname.startsWith("/login"));
  await staff.goto("/admin/leads");
  const row = staff.getByRole("row", { name: new RegExp(email) });
  await expect(row).toContainText("Trial sign-up");
  await expect(row).toContainText("spring");
  await expect(row).toContainText("No account yet");
  const csv = await (await staff.request.get("/admin/leads/export")).text();
  expect(csv).toMatch(/^email,brand,website,source,campaign,trial_status,marketing_consent,consent_wording,consent_date/);
  expect(csv).toContain(email);
  await signUp(page, `${id}-other@example.com`, "/signup?step=1");
  expect((await page.goto("/admin/leads"))?.status()).toBe(404);
  expect((await page.request.get("/admin/leads/export")).status()).toBe(404);
});

test("cancelling a trial takes one click and leaves the free snapshot in reach", async ({ page }) => {
  test.setTimeout(120_000);
  const id = unique("leaver");
  const email = `${id}@example.com`;
  await page.goto("/check");
  await page.getByLabel("Brand name").fill("Leaver Coffee");
  await page.getByLabel("Website").fill(`${id}.example`);
  await page.getByLabel("What do you sell?").fill("coffee beans");
  await page.getByRole("button", { name: "Check my brand" }).click();
  await expect(page).toHaveURL(/\/check/); // no email, no result
  await page.getByLabel("Work email").fill(email);
  await page.getByRole("button", { name: "Check my brand" }).click();
  await expect(page.getByRole("heading", { name: "Every answer" })).toBeVisible({ timeout: 40_000 });
  const link = linkIn(await mailTo(email, /Your free AI visibility check/), "/signup");
  await signUp(page, email, new URL(link).pathname + new URL(link).search);
  await createBrand(page, "Leaver Coffee", `${id}.example`);
  await page
    .getByRole("link", { name: /free trial/ })
    .first()
    .click();
  await startTrial(page);
  const billing = page.url().replace(/\?.*/, "");
  await page.getByRole("button", { name: "Cancel trial" }).click();
  await expect(page.getByText(/We will not take any payment\. You have access until/)).toBeVisible();
  await mailTo(email, /Your free trial is cancelled/);
  await page.goto("/start");
  await expect(page.getByRole("heading", { name: "Choose a plan to see this" })).toHaveCount(0); // still open until the end
  const subs = (await (await fetch(`${MOCK}/_stripe/subs`)).json()) as { id: string; metadata: { organisation_id: string } }[];
  const orgId = billing.match(/\/o\/([0-9a-f-]+)/)?.[1];
  await fetch(`${MOCK}/_stripe/move`, { method: "POST", body: JSON.stringify({ id: subs.find((s) => s.metadata.organisation_id === orgId)?.id, to: "canceled" }) });
  await page.goto("/start");
  await expect(page.getByRole("heading", { name: "Choose a plan to see this" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Export or delete data" })).toBeVisible();
  await page.getByRole("link", { name: "Open your free snapshot" }).click();
  await expect(page.getByRole("heading", { name: "Every answer" })).toBeVisible();
  await page.goto(billing);
  await expect(page.getByRole("heading", { name: "Choose a plan" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start free trial" })).toHaveCount(0);
});

test("forged webhooks are refused", async () => {
  const r = await (await fetch(`${MOCK}/_stripe/event`, { method: "POST", body: JSON.stringify({ type: "customer.subscription.updated", object: { id: "sub_x" }, secret: "whsec_wrong" }) })).json();
  expect(r.status).toBe(400);
});

test("an invited client joins, sees only their project and cannot open someone else's", async ({ page, browser }) => {
  const id = unique("agency");
  await signUp(page, `${id}@example.com`);
  await createBrand(page, "Agency Brand", `${id}.example`);
  await startTrial(page);
  const orgId = page.url().match(/\/o\/([0-9a-f-]+)/)?.[1];
  await page.goto(`/o/${orgId}/team`);
  const guest = `${id}-guest@example.com`;
  await page.getByLabel("Email", { exact: true }).fill(guest);
  await page.locator("#role").selectOption("client");
  await page.getByLabel("Agency Brand").check();
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(`Invitation sent to ${guest}`)).toBeVisible();
  const link = linkIn(await mailTo(guest, /Join Agency Brand/), "/invite/");
  await page.goto("/start");
  const projectUrl = page.url().replace(/\/setup$/, "");

  const other = await (await browser.newContext()).newPage();
  await signUp(other, guest, `/signup?next=${encodeURIComponent(new URL(link).pathname)}`);
  await expect(other.getByRole("heading", { name: "Join Agency Brand" })).toBeVisible();
  await other.getByRole("button", { name: /Join/ }).click();
  await expect(other).toHaveURL(projectUrl);

  const stranger = await (await browser.newContext()).newPage();
  await signUp(stranger, `${id}-stranger@example.com`);
  await stranger.goto(projectUrl);
  await expect(stranger.getByText("We could not find that page")).toBeVisible();
  await stranger.goto(`/o/${orgId}/billing`);
  await expect(stranger.getByText("We could not find that page")).toBeVisible();
});

test("password reset works, and wrong passwords do not", async ({ page }) => {
  const email = `${unique("reset")}@example.com`;
  await signUp(page, email);
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("do not match")).toBeVisible();
  await page.goto("/forgot");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send me a link" }).click();
  await page.goto(linkIn(await mailTo(email, /Choose a new password/), "/auth/confirm"));
  await page.getByLabel("New password").fill(`${PASSWORD}-2`);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Your password has been changed")).toBeVisible();
});

test("pages carry security headers and a nonce", async ({ request }) => {
  const r = await request.get("/login");
  expect(r.headers()["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
  expect(r.headers()["x-frame-options"]).toBe("DENY");
  expect(r.headers()["strict-transport-security"]).toContain("max-age");
  const open = await request.get("/auth/confirm?token_hash=x&type=email&next=//evil.example", { maxRedirects: 0 });
  expect(open.headers().location).not.toContain("evil");
});
