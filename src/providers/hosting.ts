import { db } from "@/lib/db";
import { endpoint } from "@/lib/endpoints";
import { env, has, optional } from "@/lib/env";
import { ProviderError, requestJson } from "@/lib/http";

/** Tells the app host to answer on a customer's own report address. Without a host key, the owner is asked to add it by hand. */
export async function addDomain(name: string): Promise<boolean> {
  if (!has("VERCEL_TOKEN") || !has("VERCEL_PROJECT_ID")) {
    await db()`insert into platform_alerts (key, message) values (${`domain:${name}`}, ${`Add the report domain ${name} to the app host, so it gets a certificate.`}) on conflict do nothing`;
    return false;
  }
  try {
    await requestJson("Vercel", `${endpoint("vercel")}/v10/projects/${env("VERCEL_PROJECT_ID")}/domains${team()}`, { headers: auth(), body: { name } });
  } catch (e) {
    if (!(e instanceof ProviderError && e.status === 409)) throw e; // already added
  }
  return true;
}
export async function removeDomain(name: string): Promise<void> {
  if (!has("VERCEL_TOKEN") || !has("VERCEL_PROJECT_ID")) return;
  await requestJson("Vercel", `${endpoint("vercel")}/v9/projects/${env("VERCEL_PROJECT_ID")}/domains/${encodeURIComponent(name)}${team()}`, { method: "DELETE", headers: auth() }).catch(() => null);
}
const auth = () => ({ authorization: `Bearer ${env("VERCEL_TOKEN")}` });
const team = () => (optional("VERCEL_TEAM_ID") ? `?teamId=${optional("VERCEL_TEAM_ID")}` : "");
