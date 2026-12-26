import { brand } from "@brand/tokens";
import { appUrl, marketingUrl } from "@/lib/env";

export const esc = (v: string): string => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
export type EmailBrand = { logoUrl?: string; name: string; primary: string; poweredBy: boolean };
export type EmailInput = { heading: string; intro?: string; body?: string; button?: { label: string; url: string }; footer?: string; custom?: EmailBrand };

const font = "'IBM Plex Sans', 'Segoe UI', Arial, sans-serif";
const display = "'Space Grotesk', 'Segoe UI', Arial, sans-serif";
export const p = (text: string) => `<p style="margin:0 0 16px;font:400 16px/1.6 ${font};color:${brand.muted}">${text}</p>`;
export const h2 = (text: string) => `<h2 style="margin:28px 0 8px;font:600 18px/1.3 ${display};letter-spacing:-0.02em;color:${brand.ink}">${esc(text)}</h2>`;
export const ul = (items: string[]) =>
  `<ul style="margin:0 0 16px;padding-left:20px">${items.map((i) => `<li style="margin:0 0 8px;font:400 16px/1.6 ${font};color:${brand.muted}">${i}</li>`).join("")}</ul>`;

/** The one email layout. `custom` swaps in the customer's own brand for report emails. */
export function layout(i: EmailInput): string {
  const accent = i.custom?.primary || brand.indigo;
  const head = i.custom
    ? i.custom.logoUrl
      ? `<img src="${esc(i.custom.logoUrl)}" alt="${esc(i.custom.name)}" height="36" style="display:block;height:36px">`
      : `<span style="font:600 22px/1 ${display};color:${accent}">${esc(i.custom.name)}</span>`
    : `<img src="${appUrl("/brand/mark.png")}" alt="" width="32" height="32" style="vertical-align:middle;border-radius:8px"> <span style="font:600 22px/32px ${display};letter-spacing:-0.02em;color:${brand.ink};vertical-align:middle">Alugence</span>`;
  const powered = i.custom ? (i.custom.poweredBy ? "Powered by Alugence" : "") : `Alugence AI Visibility · <a href="${marketingUrl()}" style="color:${brand.muted}">alugence.ai</a>`;
  // Links in our own copy take the brand colour, not the mail app's default blue.
  const linked = (html: string) => html.replace(/<a href="([^"]*)">/g, `<a href="$1" style="color:${accent}">`);
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(i.heading)}</title></head>
<body style="margin:0;background:${brand.paper};padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${brand.white};border:1px solid ${brand.mist};${i.custom ? `border-top:6px solid ${accent};` : ""}border-radius:16px"><tr><td style="padding:32px">
<div style="margin-bottom:28px">${head}</div>
<h1 style="margin:0 0 16px;font:600 26px/1.2 ${display};letter-spacing:-0.02em;color:${brand.ink}">${esc(i.heading)}</h1>
${linked(`${i.intro ? p(i.intro) : ""}${i.body ?? ""}`)}
${i.button ? `<p style="margin:24px 0"><a href="${esc(i.button.url)}" style="display:inline-block;background:${accent};color:${brand.white};font:600 16px/1 ${font};padding:14px 22px;border-radius:6px;text-decoration:none">${esc(i.button.label)}</a></p>` : ""}
</td></tr></table>
<p style="max-width:600px;margin:16px auto 0;font:400 13px/1.5 ${font};color:${brand.muted}">${[i.footer?.replace(/<a href="([^"]*)">/g, `<a href="$1" style="color:${brand.muted}">`), powered].filter(Boolean).join("<br>")}</p>
</td></tr></table></body></html>`;
}
export const toText = (html: string): string =>
  html
    .replace(/<head[\s\S]*?<\/head>/, "")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, "$2 ($1)")
    .replace(/<\/(p|h1|h2|li|tr|div)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
