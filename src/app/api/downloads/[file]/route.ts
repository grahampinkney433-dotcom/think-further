import { readFileSync } from "node:fs";
import { join } from "node:path";
import { appUrl } from "@/lib/env";
import { zip } from "@/lib/zip";

const PLUGIN = "wordpress-plugin/alugence-ai-visibility";
/** The files customers add to their own tools. Only these can be downloaded. */
const FILES: Record<string, string[]> = {
  "alugence-ai-visibility.zip": [`${PLUGIN}/alugence-ai-visibility.php`, `${PLUGIN}/readme.txt`],
  "alugence.liquid": ["shopify/alugence.liquid"],
  "alugence-worker.js": ["cloudflare-worker/worker.js"],
  "alugence-looker-studio.zip": ["looker-studio/Code.gs", "looker-studio/appsscript.json", "looker-studio/README.md"],
};
const bytes = (file: string) => Buffer.from(readFileSync(join(process.cwd(), "integrations", file), "utf8").replaceAll("https://app.alugence.ai", appUrl("").replace(/\/$/, "")));

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const { file } = await params;
  const from = Object.hasOwn(FILES, file) ? FILES[file] : null;
  if (!from) return new Response("Not found", { status: 404 });
  const body = file.endsWith(".zip") ? zip(from.map((f) => ({ name: f.split("/").slice(1).join("/"), body: bytes(f) }))) : bytes(from[0]);
  return new Response(new Uint8Array(body), {
    headers: {
      "content-type": file.endsWith(".zip") ? "application/zip" : "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${file}"`,
      "cache-control": "public, max-age=3600",
    },
  });
}
