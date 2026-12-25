import { hmac, open, seal, token } from "@/lib/crypto";
import { db, type Row } from "@/lib/db";
import { notFound, UserError } from "@/lib/errors";
import { safeFetch } from "@/lib/net";
import { assertAdmin, assertCanWrite, audit, type OrgCtx, read } from "./context";

export const endpoints = (ctx: OrgCtx) =>
  read(ctx, (tx) => tx`select id, kind, url_hint, created_at, disabled_at, failures from webhook_endpoints where organisation_id = ${ctx.organisationId} order by created_at`);

export async function addEndpoint(ctx: OrgCtx, input: { kind: "webhook" | "slack"; url: string }): Promise<string | null> {
  assertAdmin(ctx);
  assertCanWrite(ctx);
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    throw new UserError("Enter a full address, starting with https://.");
  }
  if (url.protocol !== "https:") throw new UserError("Use an address that starts with https://.");
  if (input.kind === "slack" && url.hostname !== "hooks.slack.com") throw new UserError("Paste the incoming webhook address from Slack. It starts with https://hooks.slack.com/.");
  const secret = input.kind === "webhook" ? token("whk") : null;
  await db()`insert into webhook_endpoints (organisation_id, kind, url_enc, url_hint, secret_enc) values (${ctx.organisationId}, ${input.kind}, ${seal(url.href)}, ${url.hostname}, ${secret ? seal(secret) : null})`;
  await audit(ctx, "webhook.added", url.hostname);
  return secret;
}
export async function removeEndpoint(ctx: OrgCtx, id: string): Promise<void> {
  assertAdmin(ctx);
  await db()`delete from webhook_endpoints where id = ${id} and organisation_id = ${ctx.organisationId}`;
  await audit(ctx, "webhook.removed", id);
}

/** Signed like this so a receiver can check it: `t=<seconds>,v1=<HMAC-SHA256 of "seconds.body">`. */
export async function deliver(endpoint: Row, event: { type: string; title: string; detail: string; link?: string | null; data?: unknown }): Promise<{ ok: boolean; status: number }> {
  const body =
    endpoint.kind === "slack"
      ? JSON.stringify({ text: `*${event.title}*\n${event.detail}${event.link ? `\n<${event.link}|Open in Alugence>` : ""}` })
      : JSON.stringify({ ...event, sent_at: new Date().toISOString() });
  const t = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (endpoint.secret_enc) headers["alugence-signature"] = `t=${t},v1=${hmac(open(endpoint.secret_enc), `${t}.${body}`)}`;
  let status = 0;
  try {
    status = (await safeFetch(open(endpoint.url_enc), { method: "POST", body, headers, maxRedirects: 0, maxBytes: 10_000 })).status;
  } catch {
    status = 0;
  }
  const ok = status >= 200 && status < 300;
  // Ten failures in a row switches an endpoint off, so a dead one does not slow every alert.
  await db()`update webhook_endpoints set failures = ${ok ? 0 : db()`failures + 1`}, disabled_at = case when ${ok} then null when failures >= 9 then now() else disabled_at end where id = ${endpoint.id}`;
  return { ok, status };
}
export async function testEndpoint(ctx: OrgCtx, id: string): Promise<string> {
  assertAdmin(ctx);
  const [e] = await db()`select * from webhook_endpoints where id = ${id} and organisation_id = ${ctx.organisationId}`;
  if (!e) throw notFound("That address");
  const r = await deliver(e, { type: "test", title: "Test from Alugence", detail: "If you can read this, alerts will arrive here." });
  if (!r.ok) throw new UserError(r.status ? `It answered with an error (${r.status}).` : "We could not reach it.");
  return "Test sent.";
}
