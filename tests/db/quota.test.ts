import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/lib/db";
import { write } from "@/services/context";
import { assertPromptQuota, refundCredits, reserveSpend, spendCredits, spendMeter, usage, withCredits } from "@/services/quota";
import { makeTenant, refresh, type Tenant } from "./helpers";

let t: Tenant;
beforeAll(async () => {
  t = await makeTenant("Quota Co");
});
afterAll(closeDb);

describe("quotas", () => {
  it("never lets concurrent requests overspend credits", async () => {
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => spendCredits(t.ctx, "content_draft")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(4); // 4 x 12 = 48 of 50
    expect((await usage(t.ctx)).creditsUsed).toBe(48);
  });
  it("refunds once when the work fails", async () => {
    const other = await makeTenant("Refund Co");
    await expect(withCredits(other.ctx, "content_brief", async () => Promise.reject(new Error("provider down")))).rejects.toThrow("provider down");
    expect((await usage(other.ctx)).creditsUsed).toBe(0);
    const id = await spendCredits(other.ctx, "content_brief");
    await refundCredits(other.ctx, id);
    await refundCredits(other.ctx, id);
    expect((await usage(other.ctx)).creditsUsed).toBe(0);
  });
  it("stops metered use at the limit", async () => {
    await spendMeter(t.ctx, "page_audits", 90, 100, "full");
    await expect(spendMeter(t.ctx, "page_audits", 20, 100, "full")).rejects.toThrow("full");
    await spendMeter(t.ctx, "page_audits", 10, 100, "full");
  });
  it("counts prompts and countries after the insert", async () => {
    const add = (n: number, country = "GB") =>
      write(t.ctx, async (tx) => {
        await tx`insert into prompts (organisation_id, project_id, text, country) select ${t.orgId}, ${t.projectId}, 'prompt number ' || g || ${country}, ${country} from generate_series(1, ${n}::int) g`;
        await assertPromptQuota(tx, t.ctx);
      });
    await expect(add(21)).rejects.toThrow(/20 prompts/);
    await add(19);
    await expect(add(1, "US")).rejects.toThrow(/1 country/);
  });
  it("stops paid extras at the cost cap but keeps scheduled tracking", async () => {
    const c = await makeTenant("Cap Co");
    const base = { organisationId: c.orgId, feature: "test", provider: "x", capUsd: 6 };
    expect(await reserveSpend({ ...base, kind: "extra", estimateUsd: 5 })).not.toBeNull();
    const alerts = await db()`select key from platform_alerts where key like ${`tenant-80:${c.orgId}%`}`;
    expect(alerts).toHaveLength(1);
    expect(await reserveSpend({ ...base, kind: "extra", estimateUsd: 2 })).toBeNull();
    expect(await reserveSpend({ ...base, kind: "scheduled", estimateUsd: 2 })).not.toBeNull();
  });
  it("stops everything on the kill switch and the global cap", async () => {
    await db()`update platform_flags set value = 'true' where key = 'kill_switch'`;
    expect(await reserveSpend({ organisationId: null, feature: "t", provider: "x", kind: "scheduled", estimateUsd: 0.01, capUsd: null })).toBeNull();
    await db()`update platform_flags set value = 'false' where key = 'kill_switch'`;
    expect(await reserveSpend({ organisationId: null, feature: "t", provider: "x", kind: "scheduled", estimateUsd: 100, capUsd: null })).toBeNull();
  });
  it("locks a workspace with no subscription and makes the demo read-only", async () => {
    const none = await makeTenant("Locked Co", { status: "none" });
    await expect(spendCredits(none.ctx, "prompt_ideas")).rejects.toThrow(/free trial/);
    await db()`update organisations set is_demo = true where id = ${none.orgId}`;
    expect((await refresh(none)).access.level).toBe("read_only");
  });
});
