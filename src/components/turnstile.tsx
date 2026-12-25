import Script from "next/script";
import { optional } from "@/lib/env";
/** Cloudflare's human check. Shown only when a real key is set. */
export function Turnstile({ nonce }: { nonce?: string }) {
  const key = optional("TURNSTILE_SITE_KEY");
  if (!key || key === "local") return null;
  return (
    <>
      <div className="cf-turnstile" data-sitekey={key} />
      <Script nonce={nonce} src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" />
    </>
  );
}
