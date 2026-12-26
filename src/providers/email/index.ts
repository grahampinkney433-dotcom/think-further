import { db } from "@/lib/db";
import { endpoint } from "@/lib/endpoints";
import { env, has, optional } from "@/lib/env";
import { requestJson } from "@/lib/http";
import { log } from "@/lib/log";
import { mayMarketTo, stopMarketingUrl } from "@/services/leads";
import { type EmailInput, esc, layout, toText } from "./layout";

export type Mail = {
  to: string;
  subject: string;
  template: string;
  organisationId?: string | null;
  dedupeKey?: string;
  content: EmailInput;
  fromName?: string;
  replyTo?: string;
  attachments?: { filename: string; content: string }[];
  /** Tips and offers. Refused unless this person ticked the box, and always carries a way to stop. */
  marketing?: boolean;
};

/** Sends once per dedupe key. The log row is written first, so a retry after a crash cannot send twice. */
export async function sendEmail(m: Mail): Promise<"sent" | "duplicate" | "not_sent" | "failed"> {
  if (m.marketing) {
    if (!(await mayMarketTo(m.to))) return "not_sent";
    m = { ...m, content: { ...m.content, footer: `You get this because you asked for tips and offers from Alugence. <a href="${esc(stopMarketingUrl(m.to))}">Stop these emails</a>` } };
  }
  const html = layout(m.content);
  const [row] = await db()`insert into email_log (organisation_id, dedupe_key, to_email, template, subject, html)
    values (${m.organisationId ?? null}, ${m.dedupeKey ?? null}, ${m.to}, ${m.template}, ${m.subject}, ${html})
    on conflict (dedupe_key) do update set status = 'queued' where email_log.status in ('failed', 'not_sent') returning id`;
  if (!row) return "duplicate";
  if (!has("RESEND_API_KEY")) {
    await db()`update email_log set status = 'not_sent', error = 'Email is not set up' where id = ${row.id}`;
    log("warn", "email.not_configured", { template: m.template });
    return "not_sent";
  }
  try {
    const name = (m.fromName ?? "Alugence").replace(/["<>\r\n]/g, "");
    const r = await requestJson<{ id: string }>("Resend", `${endpoint("resend")}/emails`, {
      headers: { authorization: `Bearer ${env("RESEND_API_KEY")}`, "idempotency-key": row.id },
      body: {
        from: `${name} <${optional("EMAIL_FROM") ?? "hello@alugence.ai"}>`,
        to: [m.to],
        reply_to: m.replyTo ?? optional("SUPPORT_EMAIL") ?? "hello@alugence.ai",
        subject: m.subject,
        html,
        text: toText(html),
        attachments: m.attachments,
      },
      retries: 2,
    });
    await db()`update email_log set status = 'sent', provider_id = ${r.id}, html = null where id = ${row.id}`;
    return "sent";
  } catch (e) {
    await db()`update email_log set status = 'failed', error = ${String(e).slice(0, 500)} where id = ${row.id}`;
    log("error", "email.failed", { template: m.template, reason: String(e) });
    return "failed";
  }
}
