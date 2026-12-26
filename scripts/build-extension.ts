/** Builds extension/dist and a zip for the store. `--test` also lets it read the local mock server, for the automated test only. */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

const testing = process.argv.includes("--test");
const out = testing ? ".tmp/extension-test" : "extension/dist/alugence";
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/fonts`, { recursive: true });
await build({
  entryPoints: ["extension/src/popup.ts"],
  bundle: true,
  minify: false, // The store reviews readable code faster.
  format: "iife",
  target: "chrome116",
  legalComments: "eof",
  outfile: `${out}/popup.js`,
  alias: { "@": resolve("src"), "@config": resolve("config") },
  plugins: [{ name: "small-config", setup: (b) => void b.onResolve({ filter: /^(\.\/|@\/lib\/)config$/ }, () => ({ path: resolve("extension/src/config.ts") })) }],
});
// Only the colour variables are needed from the brand file, not its Tailwind theme.
const tokens = readFileSync("brand/tokens.css", "utf8");
const css = tokens.slice(tokens.indexOf(":root {"));
writeFileSync(`${out}/popup.css`, `${css}\n${readFileSync("extension/popup.css", "utf8")}`);
cpSync("extension/popup.html", `${out}/popup.html`);
cpSync("extension/icons", `${out}/icons`, { recursive: true });
for (const f of ["space-grotesk-latin-600-normal", "ibm-plex-sans-latin-400-normal", "ibm-plex-sans-latin-600-normal"]) cpSync(`brand/fonts/${f}.woff2`, `${out}/fonts/${f}.woff2`);
const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
if (testing) manifest.host_permissions = ["http://localhost/*"];
writeFileSync(`${out}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
if (!testing) {
  rmSync("extension/dist/alugence.zip", { force: true });
  execFileSync("zip", ["-qr", "../alugence.zip", "."], { cwd: out });
}
console.log(`Built ${out}`);
