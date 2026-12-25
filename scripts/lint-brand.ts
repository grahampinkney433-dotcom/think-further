/** Colours live in brand/ and nowhere else. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "src", "extension", "integrations", "supabase/templates"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.(tsx?|css|html|js|php)$/.test(f));
const RULES: [string, RegExp][] = [
  ["hex colour", /(?<![&\w/?-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/],
  ["colour function", /\b(?:rgba?|hsla?|oklch|oklab)\(/],
  [
    "default Tailwind colour",
    /\b(?:bg|text|border|fill|stroke|ring|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/,
  ],
];
const problems: string[] = [];
for (const f of files)
  readFileSync(f, "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (line.includes("brand-lint:allow")) return;
      for (const [name, re] of RULES) if (re.test(line)) problems.push(`${f}:${i + 1}: ${name}: ${line.trim().slice(0, 100)}`);
    });
// The TypeScript copy must match the CSS.
const css = readFileSync("brand/tokens.css", "utf8").toLowerCase();
for (const m of readFileSync("brand/tokens.ts", "utf8").matchAll(/"(#[0-9A-Fa-f]{6})"/g))
  if (!css.includes(m[1].toLowerCase()) && m[1].toLowerCase() !== "#9aa0ae") problems.push(`brand/tokens.ts: ${m[1]} is not in tokens.css`);
if (problems.length) {
  console.error(`Hard-coded colours found. Use brand tokens.\n${problems.join("\n")}`);
  process.exit(1);
}
console.log(`Brand lint passed (${files.length} files).`);
