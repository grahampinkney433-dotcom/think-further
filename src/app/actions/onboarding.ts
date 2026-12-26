"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/form";
import { act, str } from "@/lib/action";
import { PAID_PLAN_IDS } from "@/lib/config";
import { domainOf } from "@/lib/domains";
import { UserError } from "@/lib/errors";
import { requireUser } from "@/services/auth";
import { orgContext } from "@/services/context";
import { saveLead } from "@/services/leads";
import { createOrganisation, createProject } from "@/services/organisations";
import { claimSnapshot } from "@/services/snapshots";

export async function begin(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const user = await requireUser("/onboarding");
    const domain = domainOf(str(f, "domain"));
    if (!domain) throw new UserError("Enter your website address, like example.com.");
    const brand = str(f, "brand") || domain;
    const orgId = await createOrganisation(user.id, brand);
    const ctx = await orgContext(user.id, orgId);
    const projectId = await createProject(ctx, { name: brand, domain, country: str(f, "country") || "GB", language: str(f, "language") || "en", brandName: brand });
    await saveLead({ email: user.email, source: "trial", brand, domain });
    const store = await cookies();
    store.delete("after_signup");
    const plan = str(f, "plan");
    const query = `plan=${(PAID_PLAN_IDS as string[]).includes(plan) ? plan : "starter"}${str(f, "currency") === "gbp" ? "&currency=gbp" : ""}`;
    const snapshot = str(f, "snapshot");
    if (snapshot && (await claimSnapshot(snapshot, orgId))) redirect(`/snapshot/${snapshot}?org=${orgId}&${query}`);
    redirect(`/o/${orgId}/billing?${query}&project=${projectId}`);
  });
}
