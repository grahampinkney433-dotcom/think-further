"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/form";
import { act, num, str, strs } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { comingSoon } from "@/lib/features";
import { requireOrg } from "@/services/auth";
import { deleteOrganisation, openPortal, setLeaving, startCheckout } from "@/services/billing";
import { projectContext } from "@/services/context";
import { archiveProject, changeMember, createApiKey, createProject, invite, revokeApiKey, revokeInvite, updateOrganisation, updateSso } from "@/services/organisations";
import { addEndpoint, removeEndpoint, testEndpoint } from "@/services/webhooks";

export async function checkout(orgId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    redirect(await startCheckout(ctx, { plan: str(f, "plan"), currency: str(f, "currency") === "gbp" ? "gbp" : "usd", interval: str(f, "interval") === "year" ? "year" : "month" }));
  });
}
export async function portal(orgId: string, flow: "update" | null, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    redirect(await openPortal(ctx, flow ?? undefined));
  });
}
export async function leave(orgId: string, leaving: boolean, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    await setLeaving(ctx, leaving);
    revalidatePath(`/o/${orgId}/billing`);
    return { ok: "" };
  });
}
export async function saveOrg(orgId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    await updateOrganisation(ctx, { name: str(f, "name"), billingEmail: str(f, "billingEmail"), currency: str(f, "currency"), retentionMonths: num(f, "retention") });
    revalidatePath(`/o/${orgId}/settings`);
  });
}
export async function saveSso(orgId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    if (comingSoon("sso")) throw new UserError("Single sign-on is coming soon.");
    await updateSso(ctx, { domain: str(f, "domain") || null, required: str(f, "required") === "1" });
  });
}
export async function removeOrg(orgId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    await deleteOrganisation(ctx, str(f, "confirm"));
    redirect("/start");
  });
}
export async function sendInvite(orgId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    await invite(ctx, { email: str(f, "email"), role: str(f, "role"), projectIds: strs(f, "projects") });
    revalidatePath(`/o/${orgId}/team`);
    return { ok: `Invitation sent to ${str(f, "email")}.` };
  });
}
export async function editMember(orgId: string, memberId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    await changeMember(ctx, memberId, str(f, "do") === "remove" ? null : str(f, "role"));
    revalidatePath(`/o/${orgId}/team`);
  });
}
export async function cancelInvite(orgId: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    await revokeInvite(ctx, id);
    revalidatePath(`/o/${orgId}/team`);
  });
}
export async function addProject(orgId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    const id = await createProject(ctx, {
      name: str(f, "name"),
      domain: str(f, "domain"),
      country: str(f, "country") || "GB",
      language: str(f, "language") || "en",
      kind: str(f, "kind") === "pitch" ? "pitch" : "client",
    });
    redirect(`/p/${id}/setup`);
  });
}
export async function removeProject(orgId: string, projectId: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const { user } = await requireOrg(orgId);
    await archiveProject(await projectContext(user.id, projectId));
    revalidatePath(`/o/${orgId}/overview`);
    return { ok: "Project archived. Its prompts no longer count towards your plan." };
  });
}
export async function newApiKey(orgId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    const secret = await createApiKey(ctx, { name: str(f, "name"), canWrite: str(f, "write") === "1", projectIds: strs(f, "projects") });
    revalidatePath(`/o/${orgId}/settings`);
    return { ok: "Key created.", secret };
  });
}
export async function removeApiKey(orgId: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    await revokeApiKey(ctx, id);
    revalidatePath(`/o/${orgId}/settings`);
  });
}
export async function newEndpoint(orgId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    const secret = await addEndpoint(ctx, { kind: str(f, "kind") === "slack" ? "slack" : "webhook", url: str(f, "url") });
    revalidatePath(`/o/${orgId}/settings`);
    return { ok: "Added.", ...(secret ? { secret } : {}) };
  });
}
export async function editEndpoint(orgId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const { ctx } = await requireOrg(orgId);
    if (str(f, "do") === "test") return { ok: await testEndpoint(ctx, id) };
    await removeEndpoint(ctx, id);
    revalidatePath(`/o/${orgId}/settings`);
  });
}
