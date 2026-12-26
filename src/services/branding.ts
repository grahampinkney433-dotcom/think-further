import { resolveCname, resolveTxt } from "node:dns/promises";
import { brand } from "@brand/tokens";
import { isColour, readable, textOn } from "@/lib/colour";
import { hmac, safeEqual } from "@/lib/crypto";
import { db, type Row } from "@/lib/db";
import { hostOf } from "@/lib/domains";
import { appUrl, env, optional } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { type FontName, fontName } from "@/lib/fonts";
import type { EmailBrand } from "@/providers/email/layout";
import { addDomain, removeDomain } from "@/providers/hosting";
import { assertAdmin, audit, type Ctx, type OrgCtx, write } from "./context";

/** How a customer's own reports look. The app itself always keeps the Alugence brand. */
export type Branding = {
  name: string;
  logo: string | null;
  primary: string;
  onPrimary: string;
  /** The main colour, darkened if needed so text and lines in it can be read on white. */
  ink: string;
  accent: string;
  headingFont: FontName;
  bodyFont: FontName;
  cover: string | null;
  sender: string;
  replyTo: string | null;
  poweredBy: boolean;
};
export async function brandingFor(ctx: Pick<Ctx, "projectId" | "project" | "organisation" | "access">): Promise<Branding> {
  const [k] = await db()`select * from brand_kits where project_id = ${ctx.projectId}`;
  const primary = isColour(k?.primary_colour ?? "") ? k.primary_colour : brand.ink;
  const accent = isColour(k?.accent_colour ?? "") ? k.accent_colour : primary === brand.ink ? brand.beam : primary;
  return {
    name: k?.sender_name || ctx.organisation.name,
    logo: k?.logo_data ?? null,
    primary,
    onPrimary: textOn(primary),
    ink: readable(primary),
    accent: readable(accent, 3),
    headingFont: fontName(k?.heading_font, "Space Grotesk"),
    bodyFont: fontName(k?.body_font, "IBM Plex Sans"),
    cover: k?.cover_title || null,
    sender: k?.sender_name || ctx.organisation.name,
    replyTo: k?.reply_to || null,
    poweredBy: !(ctx.access.plan.removeBranding && k?.hide_powered_by),
  };
}

/** Email apps do not show pictures built into a message, so the logo has its own address. The signature stops people guessing others. */
const logoKey = (projectId: string) => hmac(env("ENCRYPTION_KEY"), `logo:${projectId}`).slice(0, 24);
export const logoUrl = (projectId: string): string => appUrl(`/api/logo/${projectId}?k=${logoKey(projectId)}`);
export async function logoBytes(projectId: string, key: string): Promise<{ type: string; bytes: Buffer } | null> {
  if (!safeEqual(key, logoKey(projectId))) return null;
  const [k] = await db()`select logo_data from brand_kits where project_id = ${projectId}`;
  const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(k?.logo_data ?? "");
  return m ? { type: m[1], bytes: Buffer.from(m[2], "base64") } : null;
}
export const emailBrand = (projectId: string, b: Branding): EmailBrand => ({ name: b.name, logoUrl: b.logo ? logoUrl(projectId) : undefined, primary: b.ink, poweredBy: b.poweredBy });

const MAX_LOGO = 400_000;
/** Reads the first bytes, because a file name or type can say anything. SVG is refused: it can carry scripts, and email apps ignore it. */
export function logoData(bytes: Uint8Array): string {
  if (bytes.length > MAX_LOGO) throw new UserError("Use a logo smaller than 400 KB.");
  const b = Buffer.from(bytes);
  const type = b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? "image/png" : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? "image/jpeg" : null;
  if (!type) throw new UserError("Use a PNG or JPEG logo.");
  return `data:${type};base64,${b.toString("base64")}`;
}
export type BrandingInput = {
  primary: string;
  accent: string;
  headingFont: string;
  bodyFont: string;
  cover: string;
  sender: string;
  replyTo: string;
  hidePoweredBy: boolean;
  logo?: Uint8Array | null; // null removes it, undefined keeps it
};
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
export async function saveBranding(ctx: Ctx, i: BrandingInput): Promise<void> {
  for (const c of [i.primary, i.accent]) if (c && !isColour(c)) throw new UserError("Write colours as a # and six characters, such as the ones in your brand guide.");
  if (i.replyTo && !EMAIL.test(i.replyTo)) throw new UserError("That reply address does not look right.");
  if (i.hidePoweredBy && !ctx.access.plan.removeBranding) throw new UserError("Removing “Powered by Alugence” is part of the Growth and Agency plans.");
  const row = {
    primary_colour: i.primary.toUpperCase(),
    accent_colour: i.accent.toUpperCase(),
    heading_font: fontName(i.headingFont, "Space Grotesk"),
    body_font: fontName(i.bodyFont, "IBM Plex Sans"),
    cover_title: i.cover.slice(0, 120) || null,
    sender_name: i.sender.replace(/["<>\r\n]/g, "").slice(0, 80) || null,
    reply_to: i.replyTo || null,
    hide_powered_by: i.hidePoweredBy,
    ...(i.logo === undefined ? {} : { logo_data: i.logo ? logoData(i.logo) : null }),
  };
  await write(ctx, (tx) => tx`update brand_kits set ${tx(row)}, updated_at = now() where project_id = ${ctx.projectId}`);
  await audit(ctx, "brand_kit.saved");
}
const LOOK = ["logo_data", "primary_colour", "accent_colour", "heading_font", "body_font", "cover_title", "sender_name", "reply_to", "hide_powered_by"];
/** An agency sets its look once, and every new client project starts with it. */
export async function copyBranding(ctx: OrgCtx, fromProject: string, toProject: string): Promise<void> {
  await db()`update brand_kits t set ${db().unsafe(LOOK.map((c) => `${c} = f.${c}`).join(", "))} from brand_kits f where t.project_id = ${toProject} and f.project_id = ${fromProject} and t.organisation_id = ${ctx.organisationId} and f.organisation_id = ${ctx.organisationId}`;
}

// ---------- the customer's own web address for shared reports ----------
export const dnsLookup = { cname: resolveCname, txt: resolveTxt };
export const reportHost = (): string => optional("REPORT_CNAME") ?? new URL(appUrl()).hostname;
export const domainProof = (projectId: string): string => `alugence-verify=${hmac(env("ENCRYPTION_KEY"), `domain:${projectId}`).slice(0, 32)}`;
export async function setReportDomain(ctx: Ctx, input: string): Promise<void> {
  assertAdmin(ctx);
  const host = input ? hostOf(input) : null;
  if (input && (!host || host.split(".").length < 3)) throw new UserError("Use a subdomain, such as reports.example.com.");
  if (host && (host === new URL(appUrl()).hostname || host.endsWith("alugence.ai"))) throw new UserError("Use a subdomain of your own website.");
  const [old] = await db()`select report_domain, report_domain_verified_at from brand_kits where project_id = ${ctx.projectId}`;
  if (old?.report_domain === host) return;
  const [taken] = host ? await db()`select 1 from brand_kits where report_domain = ${host} and report_domain_verified_at is not null and project_id <> ${ctx.projectId}` : [];
  if (taken) throw new UserError("Another project already uses that address.");
  if (old?.report_domain && old.report_domain_verified_at) await removeDomain(old.report_domain);
  // An unproved claim by someone else must not stop the real owner.
  if (host) await db()`update brand_kits set report_domain = null where report_domain = ${host} and report_domain_verified_at is null`;
  await write(ctx, (tx) => tx`update brand_kits set report_domain = ${host}, report_domain_verified_at = null where project_id = ${ctx.projectId}`);
  await audit(ctx, "report_domain.set", host);
}
/** Both records are needed: the CNAME sends visitors to us, and the TXT proves who owns the name. */
export async function verifyReportDomain(ctx: Ctx): Promise<string> {
  assertAdmin(ctx);
  const [k]: Row[] = await db()`select report_domain from brand_kits where project_id = ${ctx.projectId}`;
  if (!k?.report_domain) throw new UserError("Add your address first.");
  const [cname, txt] = await Promise.all([dnsLookup.cname(k.report_domain).catch(() => [] as string[]), dnsLookup.txt(`_alugence.${k.report_domain}`).catch(() => [] as string[][])]);
  if (!txt.some((t) => t.join("") === domainProof(ctx.projectId))) throw new UserError("We cannot see the TXT record yet. New records can take an hour to appear.");
  if (!cname.some((c) => c.replace(/\.$/, "").toLowerCase() === reportHost())) throw new UserError("The TXT record is right, but the CNAME record is missing or points somewhere else.");
  const ready = await addDomain(k.report_domain);
  await write(ctx, (tx) => tx`update brand_kits set report_domain_verified_at = now() where project_id = ${ctx.projectId}`);
  await audit(ctx, "report_domain.verified", k.report_domain);
  return ready ? "Verified. The secure certificate can take a few minutes." : "Verified. We will finish the secure certificate within one working day and shared links will then use your address.";
}
