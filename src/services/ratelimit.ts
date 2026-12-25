import { sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { optional } from "@/lib/env";
import { UserError } from "@/lib/errors";

/** A fixed window kept in Postgres, so it holds across servers. Keys are hashed, so no IP address is stored. */
export async function rateLimit(name: string, key: string, limit: number, seconds: number): Promise<void> {
  if (optional("DISABLE_RATE_LIMITS") === "true" && process.env.APP_ENV !== "production") return;
  const id = `${name}:${sha256(`${optional("PERSON_HASH_SALT") ?? ""}${key}`).slice(0, 32)}`;
  const [row] = await db()`insert into rate_limits (key, window_start, hits) values (${id}, to_timestamp(floor(extract(epoch from now()) / ${seconds}::int) * ${seconds}::int), 1)
    on conflict (key, window_start) do update set hits = rate_limits.hits + 1 returning hits`;
  if (row.hits > limit) throw new UserError("Too many tries. Please wait a while and try again.", 429, "rate_limited");
}
