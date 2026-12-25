import { afterAll, expect, it } from "vitest";
import { closeDb, db } from "@/lib/db";
import { rateLimit } from "@/services/ratelimit";

afterAll(closeDb);
it("stops at the limit, keeps keys apart and stores no address", async () => {
  await Promise.all(Array.from({ length: 5 }, () => rateLimit("t", "203.0.113.9", 5, 3600)));
  await expect(rateLimit("t", "203.0.113.9", 5, 3600)).rejects.toThrow(/Too many tries/);
  await rateLimit("t", "203.0.113.10", 5, 3600);
  expect(JSON.stringify(await db()`select key from rate_limits`)).not.toContain("203.0.113");
});
