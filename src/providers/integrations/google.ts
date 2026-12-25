import { channelOfGroup, engineOfSource, pathOf } from "@/lib/attribution";
import { integrations, referrers } from "@/lib/config";
import { endpoint } from "@/lib/endpoints";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { addDays } from "@/lib/format";
import { ProviderError, requestJson } from "@/lib/http";
import type { Account, AdTermIn, Connector, Credentials, GoogleAiIn, ReferralIn, SearchIn } from "./types";

const auth = (c: Credentials) => ({ authorization: `Bearer ${c.accessToken}` });
const tokens = async (form: Record<string, string>): Promise<Credentials> => {
  const r = await requestJson("Google", `${endpoint("google")}/token`, { form: { client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), ...form } });
  return { accessToken: r.access_token, refreshToken: r.refresh_token ?? form.refresh_token, expiresAt: Date.now() + (r.expires_in - 60) * 1000, scope: r.scope };
};
/** Each Google product asks for its own scope only, so connecting Analytics never touches Ads. */
export const googleOAuth = (scope: string): NonNullable<Connector["oauth"]> => ({
  scopes: [scope],
  authorize: ({ redirect, state }) =>
    `${endpoint("google_accounts")}/o/oauth2/v2/auth?${new URLSearchParams({ client_id: env("GOOGLE_CLIENT_ID"), redirect_uri: redirect, response_type: "code", scope, access_type: "offline", prompt: "consent", state })}`,
  exchange: async ({ code, redirect }) => {
    const c = await tokens({ code, redirect_uri: redirect, grant_type: "authorization_code" });
    if (!String(c.scope ?? "").includes(scope)) throw new UserError("Google did not give us permission to read this. Please connect again and tick the box.");
    return c;
  },
});
export const googleShared: Pick<Connector, "needs" | "refresh" | "revoke"> = {
  needs: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  refresh: (c) => tokens({ refresh_token: String(c.refreshToken), grant_type: "refresh_token" }),
  revoke: async (c) => void (await requestJson("Google", `${endpoint("google")}/revoke`, { form: { token: String(c.refreshToken ?? c.accessToken) } })),
};

const day8 = (v: string) => `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
async function report(c: Credentials, property: string, body: object): Promise<{ rows: { d: string[]; m: number[] }[]; currency: string }> {
  const rows: { d: string[]; m: number[] }[] = [];
  let currency = "";
  for (let offset = 0; ; offset += 50_000) {
    const r = await requestJson("Google Analytics", `${endpoint("ga4")}/v1beta/${property}:runReport`, {
      headers: auth(c),
      body: { ...body, limit: "50000", offset: String(offset) },
      retries: 2,
      timeoutMs: 60_000,
    });
    currency = r.metadata?.currencyCode ?? currency;
    for (const x of r.rows ?? []) rows.push({ d: x.dimensionValues.map((v: { value: string }) => v.value), m: x.metricValues.map((v: { value: string }) => Number(v.value) || 0) });
    if (rows.length >= (r.rowCount ?? 0) || !r.rows?.length) return { rows, currency };
  }
}
const names = (...list: string[]) => list.map((name) => ({ name }));
const METRICS = names("sessions", "keyEvents", "ecommercePurchases", "purchaseRevenue");

export const ga4: Connector = {
  id: "ga4",
  name: "Google Analytics",
  group: "analytics",
  reads: "Daily totals of sessions, key events, purchases and revenue by channel, and the landing pages AI visitors arrive on. Nothing about individual people.",
  ...googleShared,
  oauth: googleOAuth("https://www.googleapis.com/auth/analytics.readonly"),
  accounts: async (c) => {
    const out: Account[] = [];
    let page = "";
    do {
      const r = await requestJson("Google Analytics", `${endpoint("ga4_admin")}/v1beta/accountSummaries?pageSize=200${page && `&pageToken=${page}`}`, { headers: auth(c) });
      for (const a of r.accountSummaries ?? []) for (const p of a.propertySummaries ?? []) out.push({ id: p.property, name: `${p.displayName} (${a.displayName})` });
      page = r.nextPageToken ?? "";
    } while (page);
    return out;
  },
  sync: async ({ creds, accountId, from, to, save }) => {
    const range = { dateRanges: [{ startDate: from, endDate: to }], metrics: METRICS };
    const sources = [...new Set([...Object.keys(referrers.hosts), ...Object.keys(referrers.utmSources)])];
    const [all, ai] = await Promise.all([
      report(creds, accountId, { ...range, dimensions: names("date", "sessionDefaultChannelGroup") }),
      report(creds, accountId, {
        ...range,
        dimensions: names("date", "sessionDefaultChannelGroup", "sessionSource", "landingPage"),
        dimensionFilter: {
          orGroup: {
            expressions: [
              { filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { value: "AI Assistant" } } },
              { filter: { fieldName: "sessionSource", inListFilter: { values: sources } } },
            ],
          },
        },
      }),
    ]);
    const currency = all.currency || "GBP";
    const rows = new Map<string, ReferralIn>();
    const put = (day: string, channel: ReferralIn["channel"], engine: string, landingPage: string, m: number[], sign = 1) => {
      const key = [day, channel, engine, landingPage].join("|");
      const r = rows.get(key) ?? { day, channel, engine, landingPage, sessions: 0, keyEvents: 0, purchases: 0, revenue: 0, currency };
      r.sessions += sign * m[0];
      r.keyEvents += sign * m[1];
      r.purchases += sign * m[2];
      r.revenue += sign * m[3];
      rows.set(key, r);
    };
    for (const { d, m } of all.rows) if (channelOfGroup(d[1]) !== "ai") put(day8(d[0]), channelOfGroup(d[1]), "", "", m);
    for (const { d, m } of ai.rows) {
      const group = channelOfGroup(d[1]);
      if (group === "paid") continue; // an advert inside an AI assistant is paid traffic
      put(day8(d[0]), "ai", engineOfSource(d[2]) ?? "other_ai", pathOf(d[3]) ?? "", m);
      if (group !== "ai") put(day8(d[0]), group, "", "", m, -1); // moved from the channel Google put it in, so it is counted once
    }
    await save({ referral: { system: "ga4", from, to, rows: [...rows.values()].filter((r) => r.sessions > 0 || r.revenue > 0) } });
  },
};

export const gsc: Connector = {
  id: "gsc",
  name: "Google Search Console",
  group: "analytics",
  reads: "Search queries, clicks and impressions, and how often Google's AI Overviews and AI Mode showed and sent people to your pages.",
  ...googleShared,
  oauth: googleOAuth("https://www.googleapis.com/auth/webmasters.readonly"),
  accounts: async (c) => {
    const r = await requestJson("Search Console", `${endpoint("gsc")}/webmasters/v3/sites`, { headers: auth(c) });
    return (r.siteEntry ?? [])
      .filter((s: { permissionLevel: string }) => s.permissionLevel !== "siteUnverifiedUser")
      .map((s: { siteUrl: string }) => ({ id: s.siteUrl, name: s.siteUrl.replace(/^sc-domain:/, "").replace(/^https?:\/\//, "") }));
  },
  sync: async ({ creds, accountId, from, to, save }) => {
    type R = { keys: string[]; clicks: number; impressions: number; position?: number };
    const query = async (body: object, max: number): Promise<R[]> => {
      const rows: R[] = [];
      while (rows.length < max) {
        const r = await requestJson("Search Console", `${endpoint("gsc")}/webmasters/v3/sites/${encodeURIComponent(accountId)}/searchAnalytics/query`, {
          headers: auth(creds),
          body: { type: "web", rowLimit: 25_000, startRow: rows.length, ...body },
          retries: 2,
          timeoutMs: 60_000,
        });
        rows.push(...(r.rows ?? []));
        if ((r.rows ?? []).length < 25_000) break;
      }
      return rows;
    };
    const aiFrom = [from, integrations.googleAiDataFrom].sort()[1];
    const ai = { startDate: aiFrom, endDate: to, scope: "generativeAi" };
    const [queries, days, aiDays, aiPages] = await Promise.all([
      query({ startDate: from, endDate: to, dimensions: ["date", "query"] }, 100_000),
      query({ startDate: from, endDate: to, dimensions: ["date"] }, 25_000),
      aiFrom <= to ? query({ ...ai, dimensions: ["date"] }, 25_000) : [],
      aiFrom <= to ? query({ ...ai, dimensions: ["date", "page"] }, 50_000) : [],
    ]);
    const pages = new Map<string, GoogleAiIn>();
    for (const r of aiPages) {
      const page = pathOf(r.keys[1]) ?? "/";
      const at = pages.get(`${r.keys[0]}|${page}`) ?? { day: r.keys[0], page, clicks: 0, impressions: 0 };
      at.clicks += r.clicks;
      at.impressions += r.impressions;
      pages.set(`${r.keys[0]}|${page}`, at);
    }
    await save({
      search: {
        from,
        to,
        rows: [
          ...queries.map((r): SearchIn => ({ day: r.keys[0], query: r.keys[1], clicks: r.clicks, impressions: r.impressions, position: r.position ?? null })),
          ...days.map((r): SearchIn => ({ day: r.keys[0], query: "", clicks: r.clicks, impressions: r.impressions, position: r.position ?? null })),
        ],
        ai: [...aiDays.map((r) => ({ day: r.keys[0], page: "", clicks: r.clicks, impressions: r.impressions })), ...pages.values()],
      },
    });
  },
};

const gaql = async (c: Credentials, customer: string, manager: string | undefined, query: string): Promise<any[]> => {
  const r = await requestJson<any[]>("Google Ads", `${endpoint("google_ads")}/${integrations.googleAdsVersion}/customers/${customer}/googleAds:searchStream`, {
    headers: { ...auth(c), ...(manager ? { "login-customer-id": manager } : {}) },
    body: { query },
    retries: 2,
    timeoutMs: 90_000,
  });
  return (Array.isArray(r) ? r : [r]).flatMap((x) => x.results ?? []);
};
/** Google offers one Ads scope and it also allows changes. This file only ever sends report queries, and a test holds it to that. */
export const googleAds: Connector = {
  id: "google_ads",
  name: "Google Ads",
  group: "ads",
  reads: "Monthly search terms with clicks, cost and conversions. Google only offers a permission that also allows changes. We never use it to change anything.",
  ...googleShared,
  oauth: googleOAuth("https://www.googleapis.com/auth/adwords"),
  accounts: async (c) => {
    const { resourceNames = [] } = await requestJson("Google Ads", `${endpoint("google_ads")}/${integrations.googleAdsVersion}/customers:listAccessibleCustomers`, { headers: auth(c) });
    const out = new Map<string, Account>();
    for (const id of (resourceNames as string[]).map((n) => n.split("/")[1])) {
      try {
        const rows = await gaql(
          c,
          id,
          id,
          "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.currency_code FROM customer_client WHERE customer_client.status = 'ENABLED'",
        );
        for (const r of rows)
          if (!r.customerClient.manager)
            out.set(String(r.customerClient.id), {
              id: String(r.customerClient.id),
              name: r.customerClient.descriptiveName || String(r.customerClient.id),
              detail: { manager: id, currency: r.customerClient.currencyCode },
            });
      } catch (e) {
        if (!(e instanceof ProviderError) || (e.status !== 403 && e.status !== 400)) throw e; // a closed account should not hide the others
      }
    }
    return [...out.values()];
  },
  sync: async ({ creds, accountId, settings, from, to, save }) => {
    const months: string[] = [];
    for (let m = `${from.slice(0, 7)}-01`; m <= to; m = `${addDays(m, 32).slice(0, 7)}-01`) months.push(m);
    const rows = await gaql(
      creds,
      accountId,
      settings.manager,
      `SELECT campaign_search_term_view.search_term, campaign.name, segments.month, metrics.clicks, metrics.impressions, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM campaign_search_term_view WHERE segments.month BETWEEN '${months[0]}' AND '${months[months.length - 1]}' AND metrics.clicks > 0`,
    );
    await save({
      adTerms: {
        months,
        rows: rows.map(
          (r): AdTermIn => ({
            month: r.segments.month,
            term: String(r.campaignSearchTermView.searchTerm).toLowerCase().slice(0, 300),
            campaign: r.campaign?.name ?? "",
            clicks: Number(r.metrics.clicks) || 0,
            impressions: Number(r.metrics.impressions) || 0,
            cost: (Number(r.metrics.costMicros) || 0) / 1e6,
            conversions: Number(r.metrics.conversions) || 0,
            value: Number(r.metrics.conversionsValue) || 0,
            currency: settings.currency || "GBP",
          }),
        ),
      },
    });
  },
};
