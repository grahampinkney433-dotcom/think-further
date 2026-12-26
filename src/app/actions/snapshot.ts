"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/form";
import { act, clientIp, lines, str } from "@/lib/action";
import { leads } from "@/lib/config";
import { isProduction, optional } from "@/lib/env";
import { leadToken } from "@/services/leads";
import { checkHuman, startSnapshot } from "@/services/snapshots";

export async function runCheck(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ip = await clientIp();
    await checkHuman(str(f, "cf-turnstile-response") || (optional("TURNSTILE_SITE_KEY") === "local" ? "local" : ""), ip);
    const { token, leadId } = await startSnapshot({
      email: str(f, "email"),
      consent: str(f, "consent") === "1",
      wording: leads.consentWording,
      brand: str(f, "brand"),
      domain: str(f, "domain"),
      sells: str(f, "sells"),
      country: str(f, "country"),
      prompts: lines(str(f, "prompts")),
      ip,
      source: "app",
      utm: Object.fromEntries([...f.entries()].filter(([k]) => k.startsWith("utm_")).map(([k, v]) => [k, String(v)])),
    });
    (await cookies()).set("lead", leadToken(leadId), { path: "/", maxAge: 2_592_000, httpOnly: true, sameSite: "lax", secure: isProduction() });
    redirect(`/snapshot/${token}`);
  });
}
