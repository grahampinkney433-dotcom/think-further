"use server";
import { revalidatePath } from "next/cache";
import type { FormState } from "@/components/form";
import { act, num, str } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { setFlag } from "@/services/admin";
import { requirePlatformAdmin } from "@/services/auth";
import { deleteLead } from "@/services/leads";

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
export async function setStatusNote(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const user = await requirePlatformAdmin();
    const note = str(f, "note");
    if (note.length > 400) throw new UserError("Keep the note under 400 characters.");
    await setFlag(user.id, "status_note", note);
    revalidatePath("/admin");
    return { ok: note ? "The note is on the status page." : "The note has gone." };
  });
}
export async function removeLead(id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    await requirePlatformAdmin();
    await deleteLead(id);
    revalidatePath("/admin/leads");
  });
}
