import { expect, test } from "@playwright/test";
import { createBrand, linkIn, MOCK, mailTo, PASSWORD, signUp, startTrial, unique } from "./helpers";

test("a new customer signs up, starts a trial, pays, fails a payment and cancels", async ({ page }) => {
  const id = unique("acme");
  const email = `${id}@example.com`;
  await signUp(page, email, "/signup?plan=starter&utm_source=site");
  await createBrand(page, "Acme Coffee", `${id}.example`);

  // Before a trial: billing yes, features no.
  await expect(page.getByRole("heading", { name: "Start your 7-day free trial" })).toBeVisible();
  await expect(page.getByText(/the first payment is on \d+ \w+ \d{4}/)).toBeVisible();
  const orgId = page.url().match(/\/o\/([0-9a-f-]+)/)?.[1] as string;
  await page.getByRole("button", { name: "Start free trial" }).first().click();
  await expect(page.locator("#terms")).toContainText(/We take £8 plus any VAT or sales tax on/);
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
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Cancel plan" }).click();
  await expect(page.getByText(/Cancelled\. You have access until/)).toBeVisible();
  await move("canceled");
  await page.goto("/start");
  await expect(page.getByRole("heading", { name: "Start your trial to see this" })).toBeVisible();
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
