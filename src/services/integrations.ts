import { createHash, randomBytes } from "node:crypto";
import { enqueue } from "@/jobs/queue";
import { classifyDeclared, classifyVisit, pathOf } from "@/lib/attribution";
import { integrations as limits } from "@/lib/config";
import { open, personHash, seal } from "@/lib/crypto";
import { headerKey, parseCsv, parseTable } from "@/lib/csv";
import { asService, db, json, lock, type Row, type Tx } from "@/lib/db";
import { endpoint } from "@/lib/endpoints";
import { appUrl } from "@/lib/env";
import { notConnected, UserError } from "@/lib/errors";
import { addDays, isoDay } from "@/lib/format";
import { ProviderError } from "@/lib/http";
import { log } from "@/lib/log";
import { findPersonalData } from "@/lib/pii";
import { connector, oauthReady } from "@/providers/integrations";
import type { Account, Batch, Connector, Credentials, LeadIn, OrderIn } from "@/providers/integrations/types";
import { relinkProducts } from "./analysis";
import { assertAdmin, assertCanWrite, audit, type Ctx, read, systemContext } from "./context";

const need = (id: string): Connector => {
  const c = connector(id);
  if (!c) throw new UserError("We do not know that connection.", 404);
  return c;
};
const PUBLIC = "id, provider, status, account_id, account_name, settings, last_sync_at, last_error, created_at";
export const listIntegrations = (ctx: Ctx) => read(ctx, (tx) => tx`select ${tx.unsafe(PUBLIC)} from integrations where project_id = ${ctx.projectId} and status <> 'disconnected' order by created_at`);
export const integration = async (ctx: Ctx, provider: string): Promise<Row | undefined> => (await listIntegrations(ctx)).find((i) => i.provider === provider);

// ---------- signing in ----------
export type Pending = { provider: string; projectId: string; userId: string; verifier: string; input: Record<string, string> };
export const callbackUrl = (provider: string) => appUrl(`/api/connect/${provider}/callback`);
/** Returns the address to send the person to, and a sealed note to keep in a cookie until they come back. */
export function startOAuth(ctx: Ctx, provider: string, input: Record<string, string>): { url: string; nonce: string; sealed: string } {
  assertAdmin(ctx);
  assertCanWrite(ctx);
  const c = need(provider);
  if (!oauthReady(c) || !c.oauth) throw notConnected(c.name);
  const nonce = randomBytes(18).toString("base64url"),
    verifier = randomBytes(40).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const pending: Pending = { provider, projectId: ctx.projectId, userId: ctx.userId as string, verifier, input };
  return { url: c.oauth.authorize({ redirect: callbackUrl(provider), state: nonce, challenge, input }), nonce, sealed: seal(JSON.stringify(pending)) };
}
export async function finishOAuth(ctx: Ctx, pending: Pending, query: Record<string, string>): Promise<{ pick: boolean }> {
  const c = need(pending.provider);
  if (!c.oauth || !query.code) throw new UserError("The connection was not finished. Please try again.");
  return store(ctx, c, await c.oauth.exchange({ code: query.code, redirect: callbackUrl(c.id), verifier: pending.verifier, query, input: pending.input }));
}
export async function connectWithKeys(ctx: Ctx, provider: string, input: Record<string, string>): Promise<{ pick: boolean }> {
  assertAdmin(ctx);
  const c = need(provider);
  if (!c.withKeys) throw notConnected(c.name);
  const { creds, account } = await c.withKeys(input).catch((e) => {
    if (e instanceof ProviderError) throw new UserError(`${c.name} did not accept those details. Please check them and try again.`);
    throw e;
  });
  return store(ctx, c, creds, account);
}
async function store(ctx: Ctx, c: Connector, creds: Credentials, account?: Account): Promise<{ pick: boolean }> {
  assertAdmin(ctx);
  assertCanWrite(ctx);
  const list = account ? [account] : c.accounts ? await c.accounts(creds) : [{ id: c.id, name: c.name }];
  if (!list.length) throw new UserError(`That sign-in has no ${c.name} account we can read.`);
  const only = list.length === 1 ? list[0] : null;
  const [row] = await db()`insert into integrations ${db()({
    organisation_id: ctx.organisationId,
    project_id: ctx.projectId,
    provider: c.id,
    account_id: only?.id ?? null,
    account_name: only?.name ?? null,
    settings: json(db(), only?.detail ?? {}),
    credentials_enc: seal(JSON.stringify(creds)),
    scopes: c.oauth?.scopes ?? [],
    connected_by: ctx.userId,
  } as never)}
    on conflict (project_id, provider) do update set status = 'connected', account_id = excluded.account_id, account_name = excluded.account_name, settings = integrations.settings || excluded.settings,
      credentials_enc = excluded.credentials_enc, scopes = excluded.scopes, connected_by = excluded.connected_by, last_error = null, last_sync_at = null returning id`;
  await audit(ctx, "integration.connected", c.name, { account: only?.name ?? null });
  if (only && c.sync) await enqueue("sync", { integrationId: row.id });
  return { pick: !only };
}
const load = async (ctx: Ctx, provider: string): Promise<Row> => {
  const [row] = await db()`select * from integrations where project_id = ${ctx.projectId} and provider = ${provider} and status <> 'disconnected'`;
  if (!row) throw notConnected(need(provider).name);
  return row;
};
/** Decrypted, and refreshed when close to running out. A lock stops two jobs using a one-time refresh token at once. */
export async function credentialsOf(id: string): Promise<Credentials> {
  return asService(async (tx) => {
    await lock(tx, `integration:${id}`);
    const [row] = await tx`select provider, credentials_enc from integrations where id = ${id}`;
    if (!row?.credentials_enc) throw notConnected(row ? need(row.provider).name : "That connection");
    const creds = JSON.parse(open(row.credentials_enc)) as Credentials;
    const c = need(row.provider);
    if (!creds.expiresAt || creds.expiresAt > Date.now() + 60_000 || !c.refresh) return creds;
    const fresh = await c.refresh(creds);
    await tx`update integrations set credentials_enc = ${seal(JSON.stringify(fresh))} where id = ${id}`;
    return fresh;
  });
}
/** For other parts of the app that act through a connection, such as publishing. */
export async function connectionFor(ctx: Ctx, provider: string): Promise<{ row: Row; creds: Credentials }> {
  await read(ctx, async () => null);
  const row = await load(ctx, provider);
  return { row, creds: await credentialsOf(row.id) };
}
export async function accountsOf(ctx: Ctx, provider: string): Promise<Account[]> {
  assertAdmin(ctx);
  const { creds } = await connectionFor(ctx, provider);
  return (await need(provider).accounts?.(creds)) ?? [];
}
export async function chooseAccount(ctx: Ctx, provider: string, accountId: string, settings: Record<string, string> = {}): Promise<void> {
  assertAdmin(ctx);
  assertCanWrite(ctx);
  const row = await load(ctx, provider);
  // Only an account this sign-in can really reach may be chosen.
  const account = accountId === row.account_id ? { id: accountId, name: row.account_name, detail: {} } : (await accountsOf(ctx, provider)).find((a) => a.id === accountId);
  if (!account) throw new UserError("Choose an account from the list.");
  await db()`update integrations set account_id = ${account.id}, account_name = ${account.name}, settings = settings || ${json(db(), { ...account.detail, ...settings })}, last_sync_at = ${account.id === row.account_id ? row.last_sync_at : null} where id = ${row.id}`;
  await audit(ctx, "integration.changed", account.name);
  if (need(provider).sync) await enqueue("sync", { integrationId: row.id });
}
const TABLES: Record<string, [string, string][]> = { ga4: [["referral_daily", "ga4"]], adobe: [["referral_daily", "adobe"]] };
/** Stops access, deletes the stored key, and deletes the imported data when asked. */
export async function disconnect(ctx: Ctx, provider: string, deleteData: boolean): Promise<void> {
  assertAdmin(ctx);
  const c = need(provider);
  const row = await load(ctx, provider);
  try {
    if (row.credentials_enc) await c.revoke?.(await credentialsOf(row.id));
  } catch (e) {
    log("warn", "integration.revoke_failed", { provider, reason: (e as Error).message });
  }
  await asService(async (tx) => {
    await tx`update integrations set status = 'disconnected', credentials_enc = null, cursor = '{}' where id = ${row.id}`;
    if (!deleteData) return;
    const p = ctx.projectId;
    for (const [table, system] of TABLES[provider] ?? []) await tx`delete from ${tx(table)} where project_id = ${p} and source_system = ${system}`;
    if (provider === "gsc") for (const t of ["search_daily", "google_ai_daily"]) await tx`delete from ${tx(t)} where project_id = ${p}`;
    if (provider === "google_ads") await tx`delete from ad_terms where project_id = ${p}`;
    await tx`delete from declared_sources d where project_id = ${p} and (exists (select 1 from orders o where o.project_id = ${p} and o.source_system = ${provider} and d.record_kind = 'order' and d.record_ref = o.external_id)
      or exists (select 1 from leads l where l.project_id = ${p} and l.source_system = ${provider} and d.record_kind = 'lead' and d.record_ref = l.external_id))`;
    for (const t of ["orders", "leads"]) await tx`delete from ${tx(t)} where project_id = ${p} and source_system = ${provider}`;
    for (const t of ["products", "segments"]) await tx`delete from ${tx(t)} where project_id = ${p} and source = ${provider}`;
  });
  await audit(ctx, "integration.disconnected", c.name, { deletedData: deleteData });
}

// ---------- syncing ----------
export async function syncOne(id: string): Promise<{ ok: boolean; error?: string }> {
  const [row] = await db()`select * from integrations where id = ${id} and status <> 'disconnected' and account_id is not null`;
  const c = row && connector(row.provider);
  if (!row || !c?.sync) return { ok: false, error: "Nothing to sync" };
  const ctx = await systemContext(row.project_id);
  const to = addDays(isoDay(), -1);
  const days = row.last_sync_at ? limits.repeatSyncDays : (c.firstDays ?? limits.firstSyncDays);
  const from = addDays(row.last_sync_at ? isoDay(row.last_sync_at) : to, -days);
  const started = new Date();
  try {
    const creds = await credentialsOf(id);
    const currency = await currencyOf(ctx.projectId);
    await c.sync({ creds, accountId: row.account_id, settings: row.settings, from, to, currency, site: ctx.project.domain, save: (b) => saveBatch(ctx, c.id, b) });
    await relinkProducts(ctx.projectId);
    if (!row.last_sync_at) await freshStats();
    await db()`update integrations set status = 'connected', last_sync_at = ${started}, last_error = null where id = ${id}`;
    return { ok: true };
  } catch (e) {
    const status = e instanceof ProviderError ? e.status : 0;
    const lost = status === 401 || status === 403 || /invalid_grant|invalid_token/.test(String(e));
    const message = lost ? `${c.name} no longer lets us in. Please connect again.` : e instanceof UserError ? e.message : `${c.name} did not answer properly. We will try again tomorrow.`;
    await db()`update integrations set status = 'error', last_error = ${message} where id = ${id}`;
    log("warn", "sync.failed", { provider: c.id, reason: (e as Error).message });
    return { ok: false, error: message };
  }
}
/** Postgres plans badly for a table that has just been filled. Without this the first report after a big import can take seconds. */
const freshStats = () => db()`analyze orders, leads, touches, declared_sources, referral_daily, search_daily`;
export async function syncAll(only?: string[]): Promise<{ ok: number; failed: number }> {
  const { liveProjects } = await import("./tracking");
  const projects = only ?? (await liveProjects());
  const rows = projects.length
    ? await db()`select id from integrations where project_id = any(${projects}::uuid[]) and status <> 'disconnected' and account_id is not null order by last_sync_at nulls first`
    : [];
  const n = { ok: 0, failed: 0 };
  const { pool } = await import("@/lib/http");
  await pool(rows as Row[], 6, async (r) => void ((await syncOne(r.id)).ok ? n.ok++ : n.failed++));
  return n;
}
export async function currencyOf(projectId: string): Promise<string> {
  const [s] =
    await db()`select coalesce(a.currency, upper(o.currency), 'GBP') as c from projects p join organisations o on o.id = p.organisation_id left join attribution_settings a on a.project_id = p.id where p.id = ${projectId}`;
  return s?.c ?? "GBP";
}

const chunk = <T>(list: T[], n = 1000): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));
/** The last row wins when a provider sends the same record twice. */
const lastOf = <T>(list: T[], key: (x: T) => string): T[] => [...new Map(list.map((x) => [key(x), x])).values()];
export async function saveBatch(ctx: Ctx, system: string, b: Batch): Promise<void> {
  const at = { organisation_id: ctx.organisationId, project_id: ctx.projectId };
  const who = (v?: string | null) => (v ? personHash(ctx.projectId, v) : null);
  await asService(async (tx) => {
    for (const part of chunk(lastOf(b.orders ?? [], (o) => o.externalId))) {
      await tx`insert into orders ${tx(
        part.map((o: OrderIn) => ({
          ...at,
          external_id: o.externalId,
          source_system: system,
          ordered_at: new Date(o.orderedAt),
          person_hash: who(o.person),
          visit_ref: o.visitRef?.slice(0, 80) || null,
          channel: o.last?.channel ?? null,
          engine: o.last?.engine ?? null,
          first_channel: (o.first ?? o.last)?.channel ?? null,
          first_engine: (o.first ?? o.last)?.engine ?? null,
          landing_page: o.landingPage ?? null,
          is_new_customer: o.isNew ?? null,
          segment: o.segment ?? null,
          region: o.region ?? null,
          category: o.category ?? null,
          gross: o.gross,
          refunded: o.refunded,
          margin: o.margin ?? null,
          currency: o.currency,
          skus: o.skus,
        })) as never,
      )} on conflict (project_id, source_system, external_id) do update set refunded = excluded.refunded, gross = excluded.gross, margin = excluded.margin, channel = excluded.channel, engine = excluded.engine,
        first_channel = excluded.first_channel, first_engine = excluded.first_engine, visit_ref = coalesce(excluded.visit_ref, orders.visit_ref), is_new_customer = coalesce(excluded.is_new_customer, orders.is_new_customer), updated_at = now()`;
      await declare(tx, at, "order", part);
    }
    for (const part of chunk(lastOf(b.leads ?? [], (l) => l.externalId))) {
      await tx`insert into leads ${tx(
        part.map((l: LeadIn) => ({
          ...at,
          external_id: l.externalId,
          source_system: system,
          record: l.record,
          created_on: l.createdOn,
          person_hash: who(l.person),
          visit_ref: l.visitRef?.slice(0, 80) || null,
          channel: l.last?.channel ?? null,
          engine: l.last?.engine ?? null,
          first_channel: (l.first ?? l.last)?.channel ?? null,
          first_engine: (l.first ?? l.last)?.engine ?? null,
          landing_page: l.landingPage ?? null,
          segment: l.segment ?? null,
          region: l.region ?? null,
          stage: l.stage,
          value: l.value,
          currency: l.currency,
          closed_on: l.closedOn ?? null,
        })) as never,
      )} on conflict (project_id, source_system, external_id) do update set stage = excluded.stage, value = excluded.value, currency = excluded.currency, closed_on = excluded.closed_on, channel = excluded.channel, engine = excluded.engine,
        first_channel = excluded.first_channel, first_engine = excluded.first_engine, visit_ref = coalesce(excluded.visit_ref, leads.visit_ref), segment = excluded.segment, region = excluded.region, updated_at = now()`;
      await declare(tx, at, "lead", part);
    }
    if (b.referral) {
      const { system: from, rows } = b.referral;
      await tx`delete from referral_daily where project_id = ${ctx.projectId} and source_system = ${from} and day between ${b.referral.from} and ${b.referral.to}`;
      for (const part of chunk(rows))
        await tx`insert into referral_daily ${tx(part.map((r) => ({ ...at, day: r.day, source_system: from, channel: r.channel, engine: r.engine, landing_page: r.landingPage, sessions: Math.max(0, r.sessions), key_events: Math.max(0, r.keyEvents), purchases: Math.max(0, r.purchases), revenue: r.revenue, currency: r.currency })) as never)}`;
    }
    if (b.search) {
      const { from, to } = b.search;
      await tx`delete from search_daily where project_id = ${ctx.projectId} and day between ${from} and ${to}`;
      await tx`delete from google_ai_daily where project_id = ${ctx.projectId} and day between ${from} and ${to}`;
      // People sometimes paste emails or phone numbers into a search box. Those rows are not kept.
      const clean = lastOf(b.search.rows, (r) => `${r.day}|${r.query}`).filter((r) => r.query.length <= 500 && !findPersonalData(r.query));
      for (const part of chunk(clean, 5000))
        await tx`insert into search_daily ${tx(part.map((r) => ({ ...at, day: r.day, query: r.query, clicks: r.clicks, impressions: r.impressions, position: r.position })) as never)}`;
      for (const part of chunk(b.search.ai, 5000)) await tx`insert into google_ai_daily ${tx(part.map((r) => ({ ...at, ...r })) as never)}`;
    }
    if (b.adTerms) {
      await tx`delete from ad_terms where project_id = ${ctx.projectId} and month = any(${b.adTerms.months}::date[])`;
      const rows = new Map<string, Row>();
      for (const r of b.adTerms.rows.filter((x) => !findPersonalData(x.term))) {
        const key = `${r.month}|${r.term}|${r.campaign}`;
        const o = rows.get(key);
        if (!o)
          rows.set(key, {
            ...at,
            month: r.month,
            term: r.term,
            campaign: r.campaign,
            clicks: r.clicks,
            impressions: r.impressions,
            cost: r.cost,
            conversions: r.conversions,
            conversion_value: r.value,
            currency: r.currency,
          });
        else for (const [k, v] of Object.entries({ clicks: r.clicks, impressions: r.impressions, cost: r.cost, conversions: r.conversions, conversion_value: r.value })) o[k] += v;
      }
      for (const part of chunk([...rows.values()], 3000)) await tx`insert into ad_terms ${tx(part as never)}`;
    }
    if (b.segments) {
      const names = b.segments.map((s) => s.name);
      await tx`delete from segments where project_id = ${ctx.projectId} and source = ${system} and name <> all(${names})`;
      for (const s of b.segments) {
        const kept = await tx`update segments set people = ${s.people} where project_id = ${ctx.projectId} and source = ${system} and name = ${s.name} returning id`;
        if (!kept.length) await tx`insert into segments ${tx({ ...at, name: s.name.slice(0, 120), people: s.people, source: system } as never)}`;
      }
    }
    for (const part of chunk(lastOf(b.products ?? [], (p) => p.sku)))
      await tx`insert into products ${tx(
        part.map((p) => ({
          ...at,
          sku: p.sku.slice(0, 200),
          title: p.title.slice(0, 500),
          brand: p.brand ?? null,
          url: p.url ?? null,
          gtin: p.gtin ?? null,
          price: p.price ?? null,
          currency: p.currency ?? null,
          cost: p.cost ?? null,
          stock: p.stock ?? null,
          availability: p.availability ?? null,
          category: p.category ?? null,
          description: p.description?.slice(0, 5000) ?? null,
          image_url: p.imageUrl ?? null,
          shipping: p.shipping ?? null,
          condition: p.condition ?? null,
          mpn: p.mpn ?? null,
          source: system,
        })) as never,
      )} on conflict (project_id, sku) do update set title = excluded.title, brand = excluded.brand, url = excluded.url, gtin = excluded.gtin, price = excluded.price, currency = excluded.currency,
        cost = coalesce(excluded.cost, products.cost), stock = excluded.stock, availability = excluded.availability, category = excluded.category,
        description = coalesce(excluded.description, products.description), image_url = coalesce(excluded.image_url, products.image_url), shipping = coalesce(excluded.shipping, products.shipping),
        condition = coalesce(excluded.condition, products.condition), mpn = coalesce(excluded.mpn, products.mpn), source = excluded.source, updated_at = now()`;
  });
}
const declare = async (tx: Tx, at: Row, kind: "order" | "lead", rows: { externalId: string; declared?: string | null; orderedAt?: string; createdOn?: string }[]) => {
  const said = rows.filter((r) => r.declared?.trim());
  if (!said.length) return;
  await tx`insert into declared_sources ${tx(
    said.map((r) => {
      const c = classifyDeclared(r.declared as string);
      return {
        ...at,
        record_kind: kind,
        record_ref: r.externalId,
        declared_at: new Date(r.orderedAt ?? `${r.createdOn}T12:00:00Z`),
        answer: cleanAnswer(r.declared as string),
        engine: c.engine,
        is_ai: c.isAi,
      };
    }) as never,
  )} on conflict (project_id, record_kind, record_ref) where record_ref is not null do update set answer = excluded.answer, engine = excluded.engine, is_ai = excluded.is_ai`;
};
export const cleanAnswer = (v: string): string => (findPersonalData(v) ? "(removed: contained personal details)" : v.replace(/\s+/g, " ").trim().slice(0, 200));

// ---------- files ----------
export const IMPORTS = {
  orders: {
    name: "Orders",
    needs: ["order_id", "date", "total"],
    also: ["currency", "refunded", "margin", "source", "medium", "referrer", "landing_page", "heard_about_us", "customer_id", "new_customer", "country", "category", "segment", "skus"],
  },
  leads: {
    name: "Leads and deals",
    needs: ["lead_id", "date"],
    also: ["stage", "value", "currency", "closed_date", "source", "medium", "referrer", "landing_page", "heard_about_us", "customer_id", "country", "segment"],
  },
  ad_terms: { name: "Google Ads search terms", needs: ["search_term", "month"], also: ["campaign", "clicks", "impressions", "cost", "conversions", "conv_value", "currency"] },
  products: { name: "Products", needs: ["sku", "title"], also: ["brand", "url", "gtin", "price", "currency", "cost", "stock", "availability", "category", "description", "image", "shipping", "mpn"] },
} as const;
export type ImportKind = keyof typeof IMPORTS;
const ALIASES: Record<string, string> = {
  id: "order_id",
  order: "order_id",
  order_number: "order_id",
  name: "order_id",
  created_at: "date",
  order_date: "date",
  created: "date",
  create_date: "date",
  amount: "total",
  order_total: "total",
  total_price: "total",
  refunded_amount: "refunded",
  refund: "refunded",
  utm_source: "source",
  utm_medium: "medium",
  customer: "customer_id",
  email: "customer_id",
  customer_email: "customer_id",
  contact_id: "customer_id",
  deal_id: "lead_id",
  record_id: "lead_id",
  deal_stage: "stage",
  status: "stage",
  close_date: "closed_date",
  how_did_you_hear_about_us: "heard_about_us",
  hear_about_us: "heard_about_us",
  declared_source: "heard_about_us",
  region: "country",
  shipping_country: "country",
  search_terms: "search_term",
  keyword: "search_term",
  conversion_value: "conv_value",
  conversions_value: "conv_value",
  currency_code: "currency",
  product: "title",
  product_name: "title",
  link: "url",
  quantity: "stock",
  inventory: "stock",
  product_type: "category",
  sku_list: "skus",
  barcode: "gtin",
  image_link: "image",
  image_url: "image",
}; // prettier-ignore
const STAGES: [RegExp, LeadIn["stage"]][] = [
  [/lost|disqual|unqual/, "lost"],
  [/won|customer|closed|sale/, "won"],
  [/opp|proposal|negotiat|deal|pipeline/, "opportunity"],
  [/qualif|mql|sql/, "qualified"],
];
const amount = (v = ""): number => {
  const t = v.replace(/[^\d.,-]/g, "");
  const n = Number(/,\d{1,2}$/.test(t) && !/\.\d{1,2}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
/** Reads 2026-12-25, 25/12/2026 (day first, as in the UK) or a full timestamp. */
export function readDate(v = ""): string | null {
  const t = v.trim();
  const uk = t.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/);
  const d = uk
    ? new Date(Date.UTC(+uk[3], +uk[2] - 1, +uk[1], 12))
    : /^\d{4}-\d{2}$/.test(t)
      ? new Date(`${t}-01T12:00:00Z`)
      : /^\d{4}-\d{2}-\d{2}$/.test(t)
        ? new Date(`${t}T12:00:00Z`)
        : /^\d{4}-/.test(t)
          ? new Date(t.replace(" ", "T").replace(/ ?([+-]\d{2}):?(\d{2})$/, "$1:$2"))
          : new Date(Number.NaN);
  if (Number.isNaN(d.getTime()) || (uk && (d.getUTCDate() !== +uk[1] || d.getUTCMonth() !== +uk[2] - 1))) return null;
  return d.toISOString();
}
export async function importFile(ctx: Ctx, kind: ImportKind, text: string): Promise<{ saved: number; skipped: { row: number; why: string }[] }> {
  assertCanWrite(ctx);
  const spec = IMPORTS[kind];
  if (!spec) throw new UserError("Choose what is in the file.");
  if (text.length > 10_000_000) throw new UserError("That file is over 10 MB. Split it and upload the parts.");
  const known: string[] = [...spec.needs, ...spec.also];
  const main = spec.needs[0];
  const head = (parseCsv(text.slice(0, 20_000))[0] ?? []).map(headerKey);
  const rename = (h: string): string =>
    known.includes(h) ? h : ["id", "name", "record_id", "deal_id", "order_id"].includes(h) && main.endsWith("_id") ? main : h === "name" ? "title" : (ALIASES[h] ?? h);
  const have = new Set(head.map(rename));
  const missing = spec.needs.filter((n) => !have.has(n));
  if (missing.length) throw new UserError(`The file needs ${missing.length > 1 ? "columns" : "a column"} called ${missing.join(" and ")}.`);
  const rows = parseTable(text).map((r) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(r)) if (!out[rename(k)]) out[rename(k)] = v;
    return out;
  });
  if (rows.length > 200_000) throw new UserError("Upload up to 200,000 rows at a time.");
  const currency = await currencyOf(ctx.projectId);
  const skipped: { row: number; why: string }[] = [];
  const cur = (v?: string) => (/^[A-Za-z]{3}$/.test(v ?? "") ? (v as string).toUpperCase() : currency);
  const site = ctx.project.domain;
  const visit = (r: Record<string, string>) =>
    r.source || r.medium || r.referrer || /[?&]utm_/.test(r.landing_page ?? "") ? classifyVisit({ source: r.source, medium: r.medium, referrer: r.referrer, landing: r.landing_page, site }) : null;
  const keep = <T>(make: (r: Record<string, string>) => T | string): T[] =>
    rows.flatMap((r, i) => {
      const v = make(r);
      if (typeof v !== "string") return [v];
      skipped.push({ row: i + 2, why: v });
      return [];
    });
  const b: Batch = {};
  if (kind === "orders")
    b.orders = keep((r) => {
      const when = readDate(r.date);
      if (!r.order_id) return "No order ID";
      if (!when) return `We could not read the date “${(r.date ?? "").slice(0, 30)}”`;
      const v = visit(r);
      return {
        externalId: r.order_id.slice(0, 200),
        orderedAt: when,
        person: r.customer_id || null,
        first: v,
        last: v,
        landingPage: pathOf(r.landing_page),
        declared: r.heard_about_us || null,
        isNew: /^(y|yes|true|1|new)$/i.test(r.new_customer ?? "") ? true : /^(n|no|false|0|returning)$/i.test(r.new_customer ?? "") ? false : null,
        region: r.country || null,
        category: r.category || null,
        segment: r.segment || null,
        gross: amount(r.total),
        refunded: Math.abs(amount(r.refunded)),
        margin: r.margin ? amount(r.margin) : null,
        currency: cur(r.currency),
        skus: (r.skus ?? "")
          .split(/[;|,]/)
          .map((x) => x.trim())
          .filter(Boolean),
      }; // prettier-ignore
    });
  if (kind === "leads")
    b.leads = keep((r) => {
      const when = readDate(r.date);
      if (!r.lead_id) return "No lead ID";
      if (!when) return `We could not read the date “${(r.date ?? "").slice(0, 30)}”`;
      const v = visit(r);
      return {
        externalId: r.lead_id.slice(0, 200),
        createdOn: when.slice(0, 10),
        record: "both" as const,
        person: r.customer_id || null,
        first: v,
        last: v,
        landingPage: pathOf(r.landing_page),
        declared: r.heard_about_us || null,
        region: r.country || null,
        segment: r.segment || null,
        stage: STAGES.find(([re]) => re.test((r.stage ?? "").toLowerCase()))?.[1] ?? "lead",
        value: amount(r.value),
        currency: cur(r.currency),
        closedOn: readDate(r.closed_date)?.slice(0, 10) ?? null,
      }; // prettier-ignore
    });
  if (kind === "ad_terms") {
    const list = keep((r) => {
      const when = readDate(r.month);
      if (!r.search_term || !when) return "No search term or month";
      return {
        month: `${when.slice(0, 7)}-01`,
        term: r.search_term.toLowerCase().slice(0, 300),
        campaign: r.campaign ?? "",
        clicks: Math.round(amount(r.clicks)),
        impressions: Math.round(amount(r.impressions)),
        cost: amount(r.cost),
        conversions: amount(r.conversions),
        value: amount(r.conv_value),
        currency: cur(r.currency),
      };
    });
    b.adTerms = { months: [...new Set(list.map((r) => r.month))], rows: list };
  }
  if (kind === "products")
    b.products = keep((r) => {
      if (!r.sku || !r.title) return "No SKU or title";
      return {
        sku: r.sku,
        title: r.title,
        brand: r.brand || null,
        url: r.url || null,
        gtin: r.gtin || null,
        price: r.price ? amount(r.price) : null,
        currency: cur(r.currency),
        cost: r.cost ? amount(r.cost) : null,
        stock: r.stock ? Math.round(amount(r.stock)) : null,
        availability: r.availability || null,
        category: r.category || null,
        description: r.description || null,
        imageUrl: r.image || null,
        shipping: r.shipping || null,
        mpn: r.mpn || null,
      };
    });
  await saveBatch(ctx, "csv", b);
  await freshStats();
  if (b.products?.length) await relinkProducts(ctx.projectId);
  const saved = rows.length - skipped.length;
  await audit(ctx, "data.imported", `${saved} ${spec.name.toLowerCase()}`);
  return { saved, skipped };
}

/** European Central Bank reference rates, published each working day. */
export async function updateRates(): Promise<number> {
  const [{ n }] = await db()`select count(*)::int as n from exchange_rates`;
  const res = await fetch(`${endpoint("exchange")}/stats/eurofxref/${n ? "eurofxref-daily" : "eurofxref-hist"}.xml`, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new ProviderError("ECB", `HTTP ${res.status}`, res.status, true);
  const xml = await res.text();
  const rows: Row[] = [];
  const oldest = addDays(isoDay(), -1100);
  for (const [, day, body] of xml.matchAll(/<Cube time=["'](\d{4}-\d{2}-\d{2})["']>([\s\S]*?)<\/Cube>/g)) {
    if (day < oldest) continue;
    for (const [, quote, rate] of body.matchAll(/currency=["']([A-Z]{3})["'] rate=["']([\d.]+)["']/g)) rows.push({ day, base: "EUR", quote, rate: Number(rate) });
  }
  for (const part of chunk(rows, 5000)) await db()`insert into exchange_rates ${db()(part as never)} on conflict (day, base, quote) do update set rate = excluded.rate`;
  return rows.length;
}
