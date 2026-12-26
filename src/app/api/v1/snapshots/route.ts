import { z } from "zod";
import { safeEqual } from "@/lib/crypto";
import { appUrl, optional } from "@/lib/env";
import { messageOf, UserError } from "@/lib/errors";
import { log } from "@/lib/log";
import { signupUrl } from "@/services/leads";
import { checkHuman, startSnapshot } from "@/services/snapshots";

const Body = z.object({
  email: z.string().max(254).default(""),
  marketing_consent: z.boolean().default(false),
  /** The exact words beside the box the visitor saw. */
  consent_wording: z.string().max(500).default(""),
  brand: z.string().max(200),
  domain: z.string().max(253),
  sells: z.string().max(200).default(""),
  country: z.string().length(2).default("GB"),
  prompts: z.array(z.string().max(300)).max(3).optional(),
  turnstile_token: z.string().max(4000).default(""),
  visitor_ip: z.string().max(64).default("unknown"),
  utm: z.record(z.string(), z.string()).optional(),
});
/** Used by the alugence.ai website, server to server. The key can start snapshots and do nothing else. */
export async function POST(req: Request) {
  const key = optional("SNAPSHOT_API_KEY"),
    given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!key || !safeEqual(given, key)) return Response.json({ error: { code: "unauthorised", message: "Send a valid snapshot key." } }, { status: 401 });
  try {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new UserError("Send brand, domain, email and what you sell.");
    const b = parsed.data;
    await checkHuman(b.turnstile_token, b.visitor_ip);
    if (b.marketing_consent && !b.consent_wording) throw new UserError("Send the consent wording the visitor saw.");
    const { token, leadId } = await startSnapshot({ ...b, consent: b.marketing_consent, wording: b.consent_wording, ip: b.visitor_ip, source: "website" });
    return Response.json({ token, status_url: appUrl(`/api/v1/snapshots/${token}`), result_url: appUrl(`/snapshot/${token}`), signup_url: signupUrl(leadId, token) }, { status: 202 });
  } catch (e) {
    if (!(e instanceof UserError)) log("error", "snapshot.api", { reason: String(e) });
    return Response.json({ error: { code: e instanceof UserError ? e.code : "error", message: messageOf(e) } }, { status: e instanceof UserError ? e.status : 500 });
  }
}
