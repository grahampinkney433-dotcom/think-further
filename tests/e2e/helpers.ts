import { expect, type Page } from "@playwright/test";

export const MOCK = "http://localhost:4010";
export const PASSWORD = "correct-horse-battery";
type Mail = { to: string[]; subject: string; html: string };
export async function mailTo(address: string, subject: RegExp): Promise<Mail> {
  for (let i = 0; i < 40; i++) {
    const all = (await (await fetch(`${MOCK}/_mail`)).json()) as Mail[];
    const found = all.filter((m) => m.to.includes(address) && subject.test(m.subject)).pop();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No email to ${address}`);
}
export const linkIn = (m: Mail, contains: string): string => {
  const href = [...m.html.matchAll(/href="([^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, "&")).find((h) => h.includes(contains));
  if (!href) throw new Error(`No ${contains} link`);
  return href;
};
export const unique = (name: string) => `${name}${Date.now().toString(36)}`;

export async function signUp(page: Page, email: string, path = "/signup") {
  await page.goto(path);
  // Step 1 of a trial keeps the email. An invited person goes straight to the form.
  if (await page.getByRole("button", { name: "Continue", exact: true }).isVisible()) {
    await page.getByLabel("Work email").fill(email);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByLabel("Work email")).toHaveValue(email);
  }
  await page.getByLabel("Your name").fill("Test Person");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check ")).toBeVisible();
  await page.goto(linkIn(await mailTo(email, /Confirm your email/), "/auth/confirm"));
}
export async function createBrand(page: Page, brand: string, domain: string) {
  await expect(page.getByRole("heading", { name: /Which brand/ })).toBeVisible();
  await page.getByLabel("Your website").fill(domain);
  await page.getByLabel("Your brand name").fill(brand);
  await page.getByRole("button", { name: "Continue" }).click();
}
export async function startTrial(page: Page) {
  await page.getByRole("button", { name: "Start free trial" }).first().click();
  await expect(page.getByRole("heading", { name: "Test checkout" })).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("You are all set")).toBeVisible();
}
