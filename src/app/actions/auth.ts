"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/form";
import { act, clientIp, str } from "@/lib/action";
import { leads } from "@/lib/config";
import { cleanEmail } from "@/lib/email";
import { appUrl, isProduction, optional } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { safeNext } from "@/lib/next";
import { authClient } from "@/lib/supabase";
import { requireUser, updateProfile } from "@/services/auth";
import { leadToken, saveLead } from "@/services/leads";
import { acceptInvite } from "@/services/organisations";
import { rateLimit } from "@/services/ratelimit";

const email = (f: FormData) => cleanEmail(str(f, "email"));
const password = (f: FormData) => {
  const v = String(f.get("password") ?? "");
  if (v.length < 10) throw new UserError("Use a password with at least 10 characters.");
  return v;
};

export async function signIn(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const address = email(f);
    await rateLimit("login-ip", await clientIp(), 30, 900);
    await rateLimit("login", address, 10, 900);
    const { error } = await (await authClient()).auth.signInWithPassword({ email: address, password: String(f.get("password") ?? "") });
    if (error?.code === "email_not_confirmed") throw new UserError("Confirm your email first. We sent you a link when you signed up.");
    if (error) throw new UserError("That email and password do not match.");
    redirect(safeNext(str(f, "next")));
  });
}
/** Step 1 of a trial. The address is kept before anything else is asked, so nobody who stops here is lost. */
export async function startTrialSignup(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const address = email(f);
    await rateLimit("lead-ip", await clientIp(), 20, 3600);
    const next = safeNext(str(f, "next"));
    const utm = Object.fromEntries([...new URLSearchParams(next.split("?")[1] ?? "")].filter(([k]) => k.startsWith("utm_")));
    const id = await saveLead({ email: address, source: "trial", utm, consent: str(f, "consent") === "1", wording: leads.consentWording });
    (await cookies()).set("lead", leadToken(id), { path: "/", maxAge: 2_592_000, httpOnly: true, sameSite: "lax", secure: isProduction() });
    redirect(`/signup?step=2&next=${encodeURIComponent(next)}`);
  });
}
export async function signUp(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const address = email(f);
    const secret = password(f);
    await rateLimit("signup-ip", await clientIp(), 10, 3600);
    const { error } = await (await authClient()).auth.signUp({ email: address, password: secret, options: { data: { full_name: str(f, "name").slice(0, 120) } } });
    if (!str(f, "next").startsWith("/invite/")) await saveLead({ email: address, source: "trial" });
    if (error?.code === "weak_password") throw new UserError("That password is too easy to guess. Try a longer one.");
    if (error && error.code !== "user_already_exists") throw new UserError("We could not create your account. Please try again.");
    // Remember where they were going, because the confirmation link cannot carry it.
    (await cookies()).set("after_signup", safeNext(str(f, "next")), { path: "/", maxAge: 604_800, httpOnly: true, sameSite: "lax", secure: isProduction() });
    // The same message either way, so nobody can find out who has an account.
    return { ok: `Check ${address} for a link to confirm your email. It can take a minute.` };
  });
}
export async function signInWithGoogle(f: FormData): Promise<void> {
  if (optional("GOOGLE_SIGN_IN_ENABLED") !== "true") redirect("/login");
  const { data } = await (await authClient()).auth.signInWithOAuth({ provider: "google", options: { redirectTo: appUrl(`/auth/callback?next=${encodeURIComponent(safeNext(str(f, "next")))}`) } });
  redirect(data.url ?? "/login");
}
export async function signInWithSso(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const domain = email(f).split("@")[1];
    await rateLimit("sso", await clientIp(), 20, 900);
    const { data, error } = await (await authClient()).auth.signInWithSSO({ domain, options: { redirectTo: appUrl("/auth/callback?next=/start") } });
    if (error || !data?.url) throw new UserError(`Single sign-on is not set up for ${domain}.`);
    redirect(data.url);
  });
}
export async function forgot(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const address = email(f);
    await rateLimit("forgot", address, 5, 3600);
    await (await authClient()).auth.resetPasswordForEmail(address);
    return { ok: `If ${address} has an account, a link is on its way.` };
  });
}
export async function setPassword(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await requireUser("/account/password");
    const { error } = await (await authClient()).auth.updateUser({ password: password(f) });
    if (error) throw new UserError(error.code === "same_password" ? "Choose a password you have not used here before." : "We could not change your password. Ask for a new link and try again.");
    return { ok: "Your password has been changed." };
  });
}
export async function saveProfile(_: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const user = await requireUser("/account");
    const role = str(f, "homeRole");
    await updateProfile(user.id, { name: str(f, "name"), homeRole: ["owner", "marketer", "agency", "ecommerce"].includes(role) ? role : "owner" });
  });
}
export async function signOut(): Promise<void> {
  await (await authClient()).auth.signOut({ scope: "local" });
  redirect("/login");
}
export async function setTheme(f: FormData): Promise<void> {
  const value = str(f, "theme");
  const store = await cookies();
  if (value === "dark" || value === "light") store.set("theme", value, { path: "/", maxAge: 31_536_000, sameSite: "lax", secure: isProduction() });
  else store.delete("theme");
}
export async function joinWorkspace(token: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const user = await requireUser(`/invite/${token}`);
    await acceptInvite(user, token);
    (await cookies()).delete("after_signup");
    redirect("/start");
  });
}
