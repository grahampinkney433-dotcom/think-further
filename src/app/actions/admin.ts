"use server";
import { revalidatePath } from "next/cache";
import type { FormState } from "@/components/form";
import { act, num, str } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { setFlag } from "@/services/admin";
import { requirePlatformAdmin } from "@/services/auth";

export async function setKillSwitch(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const user = await requirePlatformAdmin();
    await setFlag(user.id, "kill_switch", str(f, "on") === "1");
    revalidatePath("/admin");
    return { ok: str(f, "on") === "1" ? "All outside spending has stopped." : "Spending is back on." };
  });
}
export async function setDailyCap(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const user = await requirePlatformAdmin();
    const cap = num(f, "cap");
    if (cap === null || cap < 0 || cap > 10_000) throw new UserError("Enter an amount between 0 and 10,000.");
    await setFlag(user.id, "daily_cap_usd", cap);
    revalidatePath("/admin");
  });
}
