import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import type { FormState } from "@/components/form";
import { messageOf, UserError } from "./errors";
import { log } from "./log";

/** Wraps a server action: redirects pass through, expected errors become a message, anything else is logged and hidden. */
export async function act(fn: () => Promise<FormState | undefined>, ok = "Saved."): Promise<FormState> {
  try {
    return (await fn()) ?? { ok };
  } catch (e) {
    unstable_rethrow(e);
    if (!(e instanceof UserError)) log("error", "action.failed", { reason: e instanceof Error ? (e.stack ?? e.message) : String(e) });
    return { error: messageOf(e) };
  }
}
export const str = (f: FormData, k: string): string => String(f.get(k) ?? "").trim();
export const strs = (f: FormData, k: string): string[] => f.getAll(k).map(String).filter(Boolean);
export const lines = (v: string): string[] => [
  ...new Set(
    v
      .split(/[\n,]/)
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];
export const num = (f: FormData, k: string): number | null => {
  const v = str(f, k).replace(/[£$€,%\s]/g, "");
  return v === "" || Number.isNaN(Number(v)) ? null : Number(v);
};
/** The visitor's address, from the last proxy we trust. Used for rate limits only and stored hashed. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
}
