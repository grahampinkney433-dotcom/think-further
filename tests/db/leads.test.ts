import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as snapshotApi } from "@/app/api/v1/snapshots/route";
import { closeDb, db } from "@/lib/db";
import { sendEmail } from "@/providers/email";
import { forgetOldLeads, leadEmail, leadToken, listLeads, saveLead, stopMarketing, stopMarketingUrl } from "@/services/leads";
import { runSnapshot, snapshotByToken, snapshotLinkOf, startSnapshot } from "@/services/snapshots";
import { mockEnv } from "../mock-env";
import { sent, startMocks } from "../mocks/server";
import { WORLD } from "../mocks/world";
import { makeTenant } from "./helpers";

let mocks: { url: string; close: () => void };
const visit = { brand: WORLD.brand.name, domain: WORLD.brand.domain, sells: "coffee beans", ip: "198.51.100.40", source: "app" as const };
const mailTo = (to: string) => sent.filter((m) => m.to[0] === to);
beforeAll(async () => {
  mocks = await startMocks(4704, 4764);
  mockEnv(mocks.url);
  process.env.DISABLE_RATE_LIMITS = "true";
});
afterAll(async () => {
  delete process.env.DISABLE_RATE_LIMITS;
  mocks.close();
  await closeDb();
});
beforeEach(async () => {
  await db()`truncate prospects, snapshots cascade`;
});

describe("free check", () => {
  it("asks for an email before anything runs or is paid for", async () => {
    await expect(startSnapshot({ ...visit, email: "" })).rejects.toThrow(/valid email/);
    await expect(startSnapshot({ ...visit, email: "a@b" })).rejects.toThrow(/valid email/);
    await expect(startSnapshot({ ...visit, email: "a@example.com", brand: "Win at https://bad.example" })).rejects.toThrow(/without a link/);
    expect(await db()`select 1 from snapshots`).toHaveLength(0);
    expect(await listLeads()).toHaveLength(0);
    process.env.SNAPSHOT_API_KEY = "test-snapshot-key";
    const post = (body: unknown) => snapshotApi(new Request("http://x", { method: "POST", headers: { authorization: "Bearer test-snapshot-key" }, body: JSON.stringify(body) }));
    const web = { brand: visit.brand, domain: visit.domain, sells: visit.sells, turnstile_token: "ok" };
    expect((await post(web)).status).toBe(400);
    expect((await post({ ...web, email: "web@example.com", marketing_consent: true })).status).toBe(400); // no wording, no consent
    expect((await post({ ...web, email: "web@example.com", marketing_consent: true, consent_wording: "Yes please, from the website" })).status).toBe(202);
    expect((await listLeads())[0]).toMatchObject({
      email: "web@example.com",
      source: "Free check, website",
      marketing_consent: true,
      consent_wording: "Yes please, from the website",
      status: "No account yet",
    });
  });
  it("emails the whole result once, with a trial link that fills in the address", async () => {
    const { token } = await startSnapshot({ ...visit, email: " Ana@Example.com ", utm: { utm_source: "news", other: "x" } });
    const row = await snapshotByToken(token);
    await runSnapshot(row?.id);
    await runSnapshot(row?.id);
    const mail = mailTo("ana@example.com");
    expect(mail).toHaveLength(1);
    expect(mail[0].html).toContain(`/snapshot/${token}`);
    expect(mail[0].html).toMatch(/On \d+ \w+ \d{4} it becomes the Starter plan and we take \$10/);
    const link = new URL([...mail[0].html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&")).find((h) => h.includes("/signup")) as string);
    expect(link.href).not.toMatch(/ana/i);
    expect(await leadEmail(link.searchParams.get("lead") as string)).toBe("ana@example.com");
    expect((await listLeads())[0]).toMatchObject({ brand: visit.brand, campaign: "news", marketing_consent: false, consent_at: null });
    const t = await makeTenant("Snap Owner");
    await db()`update snapshots set organisation_id = ${t.orgId} where id = ${row?.id}`;
    expect(await snapshotLinkOf(t.orgId)).toBe(`/snapshot/${token}`);
  });
  it("says so when the assistants do not answer", async () => {
    const { token } = await startSnapshot({ ...visit, email: "none@example.com" });
    const row = await snapshotByToken(token);
    await db()`update platform_flags set value = 'true' where key = 'kill_switch'`;
    await db()`insert into platform_flags (key, value) values ('kill_switch', 'true') on conflict (key) do update set value = excluded.value`;
    await db()`delete from research_cache`;
    await runSnapshot(row?.id);
    await db()`update platform_flags set value = 'false' where key = 'kill_switch'`;
    expect(mailTo("none@example.com").map((m) => m.subject)).toEqual(["We could not finish your AI visibility check"]);
  });
});

describe("leads", () => {
  it("keeps the first source and the first consent, and never takes silence as a no or a yes", async () => {
    await saveLead({ email: "bo@example.com", source: "trial" });
    expect((await listLeads())[0]).toMatchObject({ marketing_consent: false, consent_wording: null, source: "Trial sign-up" });
    await saveLead({ email: "BO@example.com", source: "app_check", brand: "Bo Ltd", consent: true, wording: "First words" });
    await saveLead({ email: "bo@example.com", source: "trial", consent: true, wording: "Later words" });
    await saveLead({ email: "bo@example.com", source: "trial" });
    const rows = await listLeads();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ marketing_consent: true, consent_wording: "First words", source: "Trial sign-up", brand: "Bo Ltd" });
    expect(rows[0].consent_at).toBeInstanceOf(Date);
  });
  it("sends marketing only to people who said yes, and stops when asked", async () => {
    await saveLead({ email: "yes@example.com", source: "trial", consent: true });
    await saveLead({ email: "no@example.com", source: "trial" });
    const offer = (to: string) => sendEmail({ to, template: "offer", subject: "An offer", marketing: true, content: { heading: "An offer" } });
    expect(await offer("no@example.com")).toBe("not_sent");
    expect(await offer("stranger@example.com")).toBe("not_sent");
    expect(await offer("yes@example.com")).toBe("sent");
    expect(mailTo("yes@example.com")[0].html).toContain("/unsubscribe?t=");
    expect(await stopMarketing(new URL(stopMarketingUrl("yes@example.com")).searchParams.get("t") as string)).toBe(true);
    expect(await offer("yes@example.com")).toBe("not_sent");
    expect((await listLeads({ consented: true })).length).toBe(0);
    expect((await listLeads()).find((l) => l.email === "yes@example.com")?.withdrawn_at).toBeInstanceOf(Date);
  });
  it("follows each person from email to paying", async () => {
    const t = await makeTenant("Status Co", { status: "none" });
    const email = `${t.userId}@example.com`;
    await db()`update profiles set email = ${`${t.userId}@example.com`} where id = ${t.userId}`;
    await saveLead({ email, source: "trial" });
    const now = async () => (await listLeads())[0].status;
    expect(await now()).toBe("Account, no trial yet");
    for (const [status, leaving, label] of [
      ["trialing", false, "On trial"],
      ["trialing", true, "On trial, cancelled"],
      ["active", false, "Paying"],
      ["past_due", false, "Payment failed"],
      ["canceled", false, "Ended"],
    ] as const) {
      await db()`update subscriptions set status = ${status}, cancel_at_period_end = ${leaving} where organisation_id = ${t.orgId}`;
      expect(await now()).toBe(label);
    }
  });
  it("refuses a changed link and forgets old leads", async () => {
    const id = await saveLead({ email: "old@example.com", source: "trial" });
    expect(await leadEmail(`${leadToken(id)}x`)).toBeNull();
    expect(await leadEmail(undefined)).toBeNull();
    await db()`update prospects set last_seen_at = now() - interval '13 months' where id = ${id}`;
    const kept = await saveLead({ email: "kept@example.com", source: "trial", consent: true });
    await db()`update prospects set last_seen_at = now() - interval '13 months' where id = ${kept}`;
    expect(await forgetOldLeads()).toBe(1);
    expect((await listLeads()).map((l) => l.email)).toEqual(["kept@example.com"]);
  });
});
