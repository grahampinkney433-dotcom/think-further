import { classifyVisit, engineOfHost, pathOf, type Visit } from "@/lib/attribution";
import { integrations } from "@/lib/config";
import { endpoint } from "@/lib/endpoints";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { ProviderError, requestJson } from "@/lib/http";
import type { Connector, Credentials, LeadIn, ReferralIn, SegmentIn } from "./types";

const bearer = (c: Credentials) => ({ authorization: `Bearer ${c.accessToken}` });
const expiry = (seconds?: number) => (seconds ? Date.now() + (seconds - 60) * 1000 : undefined);

// ---------- HubSpot ----------
const hubspotToken = async (form: Record<string, string>): Promise<Credentials> => {
  const r = await requestJson("HubSpot", `${endpoint("hubspot")}/oauth/v1/token`, { form: { client_id: env("HUBSPOT_CLIENT_ID"), client_secret: env("HUBSPOT_CLIENT_SECRET"), ...form } });
  return { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: expiry(r.expires_in) };
};
const HUBSPOT_SCOPES = ["crm.objects.contacts.read", "crm.objects.deals.read"];
/** HubSpot labels the source and puts the site or campaign in "data 1". */
function hubspotVisit(source?: string | null, data?: string | null): Visit | null {
  if (!source) return null;
  const engine = data ? (engineOfHost(data) ?? classifyVisit({ source: data }).engine) : null;
  if (/^AI_/.test(source)) return { channel: "ai", engine: engine ?? "other_ai" };
  if (/^PAID/.test(source)) return { channel: "paid", engine: null };
  if (engine) return { channel: "ai", engine };
  const map: Record<string, Visit["channel"]> = { ORGANIC_SEARCH: "organic", DIRECT_TRAFFIC: "direct", REFERRALS: "referral", EMAIL_MARKETING: "email", SOCIAL_MEDIA: "social" };
  return { channel: map[source] ?? "other", engine: null };
}
async function hubspotSearch(c: Credentials, object: "contacts" | "deals", modified: string, properties: string[], from: string, each: (rows: any[]) => Promise<void>): Promise<void> {
  // HubSpot stops at 10,000 results for one search, so each page starts from the last change it saw.
  let since = Date.parse(`${from}T00:00:00Z`);
  let lastIds = new Set<string>();
  for (;;) {
    const r = await requestJson("HubSpot", `${endpoint("hubspot")}/crm/v3/objects/${object}/search`, {
      headers: bearer(c),
      body: {
        filterGroups: [{ filters: [{ propertyName: modified, operator: "GTE", value: String(since) }] }],
        sorts: [{ propertyName: modified, direction: "ASCENDING" }],
        properties: [...properties, modified],
        limit: 200,
      },
      retries: 3,
    });
    const rows = (r.results as any[]).filter((x) => !lastIds.has(x.id));
    if (!rows.length) return;
    await each(rows);
    if (r.results.length < 200) return;
    const last = Date.parse(rows[rows.length - 1].properties[modified]);
    lastIds = last === since ? new Set([...lastIds, ...rows.map((x) => x.id)]) : new Set(rows.filter((x) => Date.parse(x.properties[modified]) === last).map((x) => x.id));
    since = last;
  }
}
const QUALIFIED = new Set(["marketingqualifiedlead", "salesqualifiedlead", "opportunity", "customer", "evangelist"]);
const custom = (v: string | undefined) => (v && /^[a-z][a-z0-9_]{0,99}$/.test(v) ? v : null);
export const hubspot: Connector = {
  id: "hubspot",
  name: "HubSpot",
  group: "crm",
  reads: "Contacts and deals: stage, value, dates, country and where they came from. We do not ask HubSpot for names, emails, phone numbers or notes.",
  needs: ["HUBSPOT_CLIENT_ID", "HUBSPOT_CLIENT_SECRET"],
  oauth: {
    scopes: HUBSPOT_SCOPES,
    authorize: ({ redirect, state }) =>
      `${endpoint("hubspot_app")}/oauth/authorize?${new URLSearchParams({ client_id: env("HUBSPOT_CLIENT_ID"), redirect_uri: redirect, scope: HUBSPOT_SCOPES.join(" "), state })}`,
    exchange: ({ code, redirect }) => hubspotToken({ grant_type: "authorization_code", code, redirect_uri: redirect }),
  },
  refresh: (c) => hubspotToken({ grant_type: "refresh_token", refresh_token: String(c.refreshToken) }),
  revoke: async (c) => void (await requestJson("HubSpot", `${endpoint("hubspot")}/oauth/v1/refresh-tokens/${c.refreshToken}`, { method: "DELETE" })),
  accounts: async (c) => {
    const r = await requestJson("HubSpot", `${endpoint("hubspot")}/oauth/v1/access-tokens/${c.accessToken}`);
    return [{ id: String(r.hub_id), name: r.hub_domain ?? String(r.hub_id) }];
  },
  sync: async ({ creds, settings, from, currency, save }) => {
    const ref = custom(settings.ref_property),
      heard = custom(settings.heard_property);
    const src = ["hs_analytics_source", "hs_analytics_source_data_1", "hs_analytics_latest_source", "hs_analytics_latest_source_data_1"];
    const visits = (p: any) => {
      const first = hubspotVisit(p.hs_analytics_source, p.hs_analytics_source_data_1);
      return { first, last: hubspotVisit(p.hs_analytics_latest_source, p.hs_analytics_latest_source_data_1) ?? first };
    };
    await hubspotSearch(
      creds,
      "contacts",
      "lastmodifieddate",
      ["createdate", "lifecyclestage", "country", "industry", "hs_analytics_first_url", ...src, ...[ref, heard].filter((x) => x !== null)],
      from,
      (rows) =>
        save({
          leads: rows.map(
            ({ id, properties: p }): LeadIn => ({
              externalId: `contact:${id}`,
              record: "lead",
              createdOn: String(p.createdate).slice(0, 10),
              person: `hubspot:${id}`,
              ...visits(p),
              visitRef: ref ? p[ref] : null,
              declared: heard ? p[heard] : null,
              landingPage: pathOf(p.hs_analytics_first_url),
              segment: p.industry || null,
              region: p.country || null,
              stage: QUALIFIED.has(p.lifecyclestage) ? "qualified" : "lead",
              value: 0,
              currency,
            }),
          ),
        }),
    );
    await hubspotSearch(creds, "deals", "hs_lastmodifieddate", ["createdate", "closedate", "amount", "deal_currency_code", "hs_is_closed", "hs_is_closed_won", ...src], from, (rows) =>
      save({
        leads: rows.map(
          ({ id, properties: p }): LeadIn => ({
            externalId: `deal:${id}`,
            record: "deal",
            createdOn: String(p.createdate).slice(0, 10),
            ...visits(p),
            stage: p.hs_is_closed_won === "true" ? "won" : p.hs_is_closed === "true" ? "lost" : "opportunity",
            value: Number(p.amount) || 0,
            currency: p.deal_currency_code || currency,
            closedOn: p.hs_is_closed === "true" && p.closedate ? String(p.closedate).slice(0, 10) : null,
          }),
        ),
      }),
    );
  },
};

// ---------- Salesforce ----------
const salesforceToken = async (form: Record<string, string>, old?: Credentials): Promise<Credentials> => {
  const r = await requestJson("Salesforce", `${endpoint("salesforce")}/services/oauth2/token`, {
    form: { client_id: env("SALESFORCE_CLIENT_ID"), client_secret: env("SALESFORCE_CLIENT_SECRET"), ...form },
  });
  const host = new URL(r.instance_url).hostname;
  if (!/(^|\.)(salesforce|force)\.com$/.test(host) && !process.env.MOCK_BASE_URL) throw new UserError("That reply did not come from Salesforce.");
  return { accessToken: r.access_token, refreshToken: r.refresh_token ?? old?.refreshToken, instance: r.instance_url, expiresAt: Date.now() + 3_600_000 };
};
async function soql(c: Credentials, query: string, each: (rows: any[]) => Promise<void>): Promise<void> {
  let next: string | null = `/services/data/${integrations.salesforceVersion}/query?q=${encodeURIComponent(query)}`;
  while (next) {
    const r: any = await requestJson("Salesforce", `${c.instance}${next}`, { headers: bearer(c), timeoutMs: 60_000 });
    if (r.records.length) await each(r.records);
    next = r.nextRecordsUrl ?? null;
  }
}
export const salesforce: Connector = {
  id: "salesforce",
  name: "Salesforce",
  group: "crm",
  reads: "Leads and opportunities: stage, amount, dates, country and lead source. We do not ask for names, emails, phone numbers or notes.",
  needs: ["SALESFORCE_CLIENT_ID", "SALESFORCE_CLIENT_SECRET"],
  oauth: {
    scopes: ["api", "refresh_token"],
    pkce: true,
    authorize: ({ redirect, state, challenge }) =>
      `${endpoint("salesforce")}/services/oauth2/authorize?${new URLSearchParams({ response_type: "code", client_id: env("SALESFORCE_CLIENT_ID"), redirect_uri: redirect, scope: "api refresh_token", state, code_challenge: challenge, code_challenge_method: "S256" })}`,
    exchange: ({ code, redirect, verifier }) => salesforceToken({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier }),
  },
  refresh: (c) => salesforceToken({ grant_type: "refresh_token", refresh_token: String(c.refreshToken) }, c),
  revoke: async (c) => void (await requestJson("Salesforce", `${endpoint("salesforce")}/services/oauth2/revoke`, { form: { token: String(c.refreshToken) } }).catch(() => {})),
  accounts: async (c) => [{ id: String(c.instance), name: new URL(String(c.instance)).hostname.split(".")[0] }],
  sync: async ({ creds, from, currency, save }) => {
    const since = `SystemModstamp >= ${from}T00:00:00Z`;
    await soql(creds, `SELECT Id, CreatedDate, Status, IsConverted, LeadSource, Country, Industry FROM Lead WHERE ${since} ORDER BY SystemModstamp`, (rows) =>
      save({
        leads: rows.map(
          (r): LeadIn => ({
            externalId: `lead:${r.Id}`,
            record: "lead",
            createdOn: r.CreatedDate.slice(0, 10),
            declared: r.LeadSource,
            segment: r.Industry,
            region: r.Country,
            stage: r.IsConverted || /^(?!un).*qualified/i.test(r.Status ?? "") ? "qualified" : "lead",
            value: 0,
            currency,
          }),
        ),
      }),
    );
    // Only companies that use several currencies have the currency field.
    const several = await requestJson("Salesforce", `${creds.instance}/services/data/${integrations.salesforceVersion}/query?q=${encodeURIComponent("SELECT IsoCode FROM CurrencyType LIMIT 1")}`, {
      headers: bearer(creds),
    })
      .then(() => true)
      .catch((e) => {
        if (e instanceof ProviderError && e.status === 400) return false;
        throw e;
      });
    await soql(creds, `SELECT Id, CreatedDate, CloseDate, Amount, IsWon, IsClosed, LeadSource${several ? ", CurrencyIsoCode" : ""} FROM Opportunity WHERE ${since} ORDER BY SystemModstamp`, (rows) =>
      save({
        leads: rows.map(
          (r): LeadIn => ({
            externalId: `opportunity:${r.Id}`,
            record: "deal",
            createdOn: r.CreatedDate.slice(0, 10),
            declared: r.LeadSource,
            stage: r.IsWon ? "won" : r.IsClosed ? "lost" : "opportunity",
            value: Number(r.Amount) || 0,
            currency: r.CurrencyIsoCode ?? currency,
            closedOn: r.IsClosed ? r.CloseDate : null,
          }),
        ),
      }),
    );
  },
};

// ---------- Klaviyo ----------
const klaviyoToken = (form: Record<string, string>) =>
  requestJson("Klaviyo", `${endpoint("klaviyo")}/oauth/token`, {
    headers: { authorization: `Basic ${Buffer.from(`${env("KLAVIYO_CLIENT_ID")}:${env("KLAVIYO_CLIENT_SECRET")}`).toString("base64")}` },
    form,
  }).then((r): Credentials => ({ accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: expiry(r.expires_in) }));
export const klaviyo: Connector = {
  id: "klaviyo",
  name: "Klaviyo",
  group: "crm",
  reads: "The names of your segments and how many people are in each. Never the people themselves. Segments smaller than 20 are ignored.",
  needs: ["KLAVIYO_CLIENT_ID", "KLAVIYO_CLIENT_SECRET"],
  oauth: {
    scopes: ["accounts:read", "segments:read"],
    pkce: true,
    authorize: ({ redirect, state, challenge }) =>
      `${endpoint("klaviyo_app")}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: env("KLAVIYO_CLIENT_ID"), redirect_uri: redirect, scope: "accounts:read segments:read", state, code_challenge: challenge, code_challenge_method: "S256" })}`,
    exchange: ({ code, redirect, verifier }) => klaviyoToken({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier }),
  },
  refresh: (c) => klaviyoToken({ grant_type: "refresh_token", refresh_token: String(c.refreshToken) }),
  sync: async ({ creds, save }) => {
    const headers = { ...bearer(creds), revision: integrations.klaviyoRevision };
    const segments: SegmentIn[] = [];
    let next: string | null = `${endpoint("klaviyo")}/api/segments?fields[segment]=name,is_active`;
    const ids: string[] = [];
    while (next && ids.length < 60) {
      const r: any = await requestJson("Klaviyo", next, { headers });
      ids.push(...r.data.filter((s: any) => s.attributes.is_active !== false).map((s: any) => s.id));
      next = r.links?.next ?? null;
    }
    for (const id of ids.slice(0, 60)) {
      const r = await requestJson("Klaviyo", `${endpoint("klaviyo")}/api/segments/${id}?additional-fields[segment]=profile_count`, { headers, retries: 4 });
      const people = r.data.attributes.profile_count;
      if (people >= integrations.minSegmentPeople) segments.push({ name: r.data.attributes.name, people });
    }
    await save({ segments });
  },
};

// ---------- Adobe Analytics ----------
const adobeToken = async (clientId: string, clientSecret: string): Promise<Credentials> => {
  const r = await requestJson("Adobe", `${endpoint("adobe_ims")}/ims/token/v3`, {
    form: { grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret, scope: "openid,AdobeID,additional_info.projectedProductContext" },
  });
  return { accessToken: r.access_token, expiresAt: expiry(r.expires_in), clientId, clientSecret };
};
export const adobe: Connector = {
  id: "adobe",
  name: "Adobe Analytics",
  group: "analytics",
  reads: "Daily visits, orders and revenue by referring website. Nothing about individual people.",
  needs: [],
  fields: [
    { name: "client_id", label: "Client ID", hint: "Adobe Developer Console, your project, OAuth Server-to-Server" },
    { name: "client_secret", label: "Client secret", secret: true },
    { name: "org", label: "Organisation ID", hint: "Ends in @AdobeOrg" },
    { name: "company", label: "Global company ID" },
    { name: "suite", label: "Report suite ID" },
  ],
  withKeys: async (i) => {
    if (!/^[\w-]+$/.test(i.company ?? "") || !/^[\w.-]+$/.test(i.suite ?? "") || !/@AdobeOrg$/.test(i.org ?? "")) throw new UserError("Check the organisation, company and report suite IDs.");
    const creds = await adobeToken(i.client_id, i.client_secret).catch(() => {
      throw new UserError("Adobe did not accept that client ID and secret.");
    });
    return { creds: { ...creds, org: i.org, company: i.company }, account: { id: i.suite, name: i.suite } };
  },
  firstDays: 90,
  refresh: async (c) => ({ ...c, ...(await adobeToken(String(c.clientId), String(c.clientSecret))) }),
  sync: async ({ creds, accountId, from, to, currency, save }) => {
    const run = async (dimension: string | null, dateFrom: string, dateTo: string): Promise<any> =>
      requestJson("Adobe", `${endpoint("adobe")}/api/${creds.company}/reports`, {
        headers: { ...bearer(creds), "x-api-key": String(creds.clientId), "x-gw-ims-org-id": String(creds.org) },
        body: {
          rsid: accountId,
          globalFilters: [{ type: "dateRange", dateRange: `${dateFrom}T00:00:00.000/${dateTo}T23:59:59.999` }],
          metricContainer: { metrics: ["metrics/visits", "metrics/orders", "metrics/revenue"].map((id, n) => ({ columnId: String(n), id })) },
          ...(dimension ? { dimension, settings: { limit: 400, page: 0 } } : {}),
        },
        retries: 3,
        timeoutMs: 60_000,
      });
    const rows: ReferralIn[] = [];
    for (let day = from; day <= to; day = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) {
      const [all, hosts] = await Promise.all([run(null, day, day), run("variables/referringdomain", day, day)]);
      const total: number[] = all.summaryData?.totals ?? [0, 0, 0];
      const found = new Map<string, number[]>();
      for (const r of hosts.rows ?? []) {
        const engine = engineOfHost(r.value);
        if (engine)
          found.set(
            engine,
            (found.get(engine) ?? [0, 0, 0]).map((v, i) => v + (r.data[i] || 0)),
          );
      }
      const add = (channel: ReferralIn["channel"], engine: string, m: number[]) =>
        rows.push({ day, channel, engine, landingPage: "", sessions: Math.round(m[0]), keyEvents: 0, purchases: m[1], revenue: m[2], currency });
      for (const [engine, m] of found) add("ai", engine, m);
      add(
        "other",
        "",
        total.map((v, i) => v - [...found.values()].reduce((s, m) => s + m[i], 0)),
      );
    }
    await save({ referral: { system: "adobe", from, to, rows } });
  },
};
