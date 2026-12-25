import { DECLARED_OPTIONS } from "@/lib/attribution";
import { appUrl } from "@/lib/env";
import { siteScript } from "@/lib/site-script";

export const dynamic = "force-dynamic"; // the app's own address is only known when it runs
export const GET = () =>
  new Response(siteScript(appUrl(), DECLARED_OPTIONS), {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
      "cross-origin-resource-policy": "cross-origin",
      "access-control-allow-origin": "*",
    },
  });
