import { createHmac } from "node:crypto";
import { personHash, safeEqual } from "@/lib/crypto";
import { db } from "@/lib/db";
import { optional } from "@/lib/env";
import { log } from "@/lib/log";

/** Shopify's required privacy messages, and notice that a shop removed the app. */
export async function POST(req: Request) {
  const secret = optional("SHOPIFY_CLIENT_SECRET");
  const body = await req.text();
  if (!secret || !safeEqual(req.headers.get("x-shopify-hmac-sha256") ?? "", createHmac("sha256", secret).update(body).digest("base64"))) return new Response(null, { status: 401 });
  const topic = req.headers.get("x-shopify-topic") ?? "";
  const data = JSON.parse(body) as { shop_domain?: string; customer?: { id: number }; orders_to_redact?: number[] };
  const shop = data.shop_domain ?? req.headers.get("x-shopify-shop-domain") ?? "";
  const rows = await db()`select id, project_id from integrations where provider = 'shopify' and account_id = ${shop}`;
  for (const r of rows) {
    if (topic === "customers/redact") {
      const who = data.customer ? personHash(r.project_id, `gid://shopify/Customer/${data.customer.id}`) : null;
      await db()`update orders set person_hash = null, visit_ref = null where project_id = ${r.project_id} and source_system = 'shopify' and (person_hash = ${who} or external_id = any(${(data.orders_to_redact ?? []).map(String)}))`;
    }
    if (topic === "shop/redact") {
      for (const t of ["orders", "products"]) await db()`delete from ${db()(t)} where project_id = ${r.project_id} and ${db()(t === "orders" ? "source_system" : "source")} = 'shopify'`;
      await db()`delete from integrations where id = ${r.id}`;
    }
    if (topic === "app/uninstalled") await db()`update integrations set status = 'disconnected', credentials_enc = null where id = ${r.id}`;
  }
  // customers/data_request: we hold no names, emails or addresses, only a one-way reference, so there is nothing readable to send. It is logged for the shop owner to ask about.
  log("info", "shopify.privacy", { topic, shops: rows.length });
  return new Response(null, { status: 200 });
}
