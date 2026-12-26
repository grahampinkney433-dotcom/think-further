import { leads as rules } from "@/lib/config";
import { sign, verifySigned } from "@/lib/crypto";
import { db, json } from "@/lib/db";
import { cleanEmail } from "@/lib/email";
import { appUrl } from "@/lib/env";

export type LeadSource = "website_check" | "app_check" | "trial";
export const SOURCES: Record<LeadSource, string> = { website_check: "Free check, website", app_check: "Free check, app", trial: "Trial sign-up" };
const DAY = 86_400;

/** Keeps one row a person. The first source stays. Leaving the box empty later does not undo a yes; only the "stop" link does. */
export async function saveLead(i: {
  email: string;
  source: LeadSource;
  brand?: string | null;
  domain?: string | null;
  utm?: Record<string, string>;
  consent?: boolean;
  wording?: string;
}): Promise<string> {
  const consent = i.consent === true;
  const wording = (i.wording || rules.consentWording).slice(0, 500);
  const [r] = await db()`insert into prospects (email, source, brand, domain, utm, marketing_consent, consent_wording, consent_at)
    values (${cleanEmail(i.email)}, ${i.source}, ${i.brand || null}, ${i.domain || null}, ${json(db(), campaign(i.utm))}, ${consent}, ${consent ? wording : null}, ${consent ? new Date() : null})
    on conflict (email) do update set
      brand = coalesce(excluded.brand, prospects.brand), domain = coalesce(excluded.domain, prospects.domain),
      utm = case when prospects.utm = '{}'::jsonb then excluded.utm else prospects.utm end,
      consent_wording = case when excluded.marketing_consent and not prospects.marketing_consent then excluded.consent_wording else prospects.consent_wording end,
      consent_at = case when excluded.marketing_consent and not prospects.marketing_consent then excluded.consent_at else prospects.consent_at end,
      withdrawn_at = case when excluded.marketing_consent then null else prospects.withdrawn_at end,
      marketing_consent = prospects.marketing_consent or excluded.marketing_consent, last_seen_at = now()
    returning id`;
  return r.id;
}
export const campaign = (utm?: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(utm ?? {})
      .filter(([k]) => /^utm_\w+$/.test(k))
      .map(([k, v]) => [k, String(v).slice(0, 100)]),
  );

/** A signed reference that fills in the sign-up form. The address itself never goes in a link. */
export const leadToken = (id: string): string => sign({ lead: id }, 30 * DAY);
export async function leadEmail(token: string | undefined): Promise<string | null> {
  const id = token && verifySigned<{ lead?: string }>(token)?.lead;
  if (!id) return null;
  const [r] = await db()`select email from prospects where id = ${id}`;
  return r?.email ?? null;
}
export const signupUrl = (leadId: string, snapshotToken: string): string => appUrl(`/signup?plan=starter&snapshot=${snapshotToken}&lead=${encodeURIComponent(leadToken(leadId))}`);

// ---------- marketing consent ----------
export const mayMarketTo = async (email: string): Promise<boolean> => (await db()`select 1 from prospects where email = ${email.toLowerCase()} and marketing_consent`).length > 0;
export const stopMarketingUrl = (email: string): string => appUrl(`/unsubscribe?t=${encodeURIComponent(sign({ marketing: email.toLowerCase() }, 400 * DAY))}`);
export async function stopMarketing(token: string): Promise<boolean> {
  const email = verifySigned<{ marketing?: string }>(token)?.marketing;
  if (!email) return false;
  await db()`update prospects set marketing_consent = false, withdrawn_at = now() where email = ${email} and marketing_consent`;
  return true;
}

// ---------- the list ----------
export type Lead = {
  id: string;
  email: string;
  source: string;
  brand: string | null;
  domain: string | null;
  status: string;
  marketing_consent: boolean;
  consent_wording: string | null;
  consent_at: Date | null;
  withdrawn_at: Date | null;
  campaign: string;
  created_at: Date;
  last_seen_at: Date;
};
/** Trial status is read from the live subscription each time, so it cannot go stale. The furthest any of their workspaces has got wins. */
export async function listLeads(o: { consented?: boolean; limit?: number } = {}): Promise<Lead[]> {
  const rows = await db()`select p.*, a.id as account, s.status as sub, s.cancel_at_period_end as leaving from prospects p
    left join profiles a on a.email = p.email
    left join lateral (select s.status, s.cancel_at_period_end from members m join subscriptions s on s.organisation_id = m.organisation_id where m.user_id = a.id and m.role = 'owner'
      order by array_position(array['active','past_due','unpaid','trialing','canceled'], s.status) nulls last limit 1) s on true
    ${o.consented ? db()`where p.marketing_consent` : db()``} order by p.created_at desc limit ${o.limit ?? 100_000}`;
  return rows.map((r) => ({
    ...(r as unknown as Lead),
    source: SOURCES[r.source as LeadSource],
    status: statusOf(r.account, r.sub, r.leaving),
    campaign: [r.utm.utm_source, r.utm.utm_medium, r.utm.utm_campaign].filter(Boolean).join(" / "),
  }));
}
function statusOf(account: string | null, sub: string | null, leaving: boolean | null): string {
  if (!account) return "No account yet";
  if (sub === "trialing") return leaving ? "On trial, cancelled" : "On trial";
  if (sub === "active") return leaving ? "Paying, cancelled" : "Paying";
  if (sub === "past_due" || sub === "unpaid") return "Payment failed";
  if (sub === "canceled") return "Ended";
  return "Account, no trial yet";
}
export async function deleteLead(id: string): Promise<void> {
  await db()`delete from prospects where id = ${id}`;
}
/** Leads who never became customers are not kept for ever. */
export async function forgetOldLeads(): Promise<number> {
  return (
    await db()`delete from prospects p where last_seen_at < now() - make_interval(months => case when marketing_consent then ${rules.monthsWithConsent}::int else ${rules.monthsWithoutConsent}::int end)
      and not exists (select 1 from profiles a where a.email = p.email)`
  ).count;
}
