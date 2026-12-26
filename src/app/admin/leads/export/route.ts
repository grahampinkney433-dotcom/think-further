import { toCsv } from "@/lib/csv";
import { requirePlatformAdmin } from "@/services/auth";
import { listLeads } from "@/services/leads";

export async function GET(req: Request): Promise<Response> {
  await requirePlatformAdmin();
  const consented = new URL(req.url).searchParams.get("show") === "marketing";
  const rows = (await listLeads({ consented })).map((r) => ({
    email: r.email,
    brand: r.brand,
    website: r.domain,
    source: r.source,
    campaign: r.campaign,
    trial_status: r.status,
    marketing_consent: r.marketing_consent ? "yes" : "no",
    consent_wording: r.consent_wording,
    consent_date: r.consent_at,
    consent_withdrawn: r.withdrawn_at,
    first_seen: r.created_at,
    last_seen: r.last_seen_at,
  }));
  const columns = ["email", "brand", "website", "source", "campaign", "trial_status", "marketing_consent", "consent_wording", "consent_date", "consent_withdrawn", "first_seen", "last_seen"];
  return new Response(toCsv(rows, columns), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="alugence-leads${consented ? "-marketing" : ""}.csv"`, "cache-control": "private, no-store" },
  });
}
