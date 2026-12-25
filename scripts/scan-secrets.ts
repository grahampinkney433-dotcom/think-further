/** Blocks commits that contain credentials. Runs on staged files in the pre-commit hook and on every tracked file in CI. */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const RULES: [string, RegExp][] = [
  ["Stripe key", /\b[rs]k_(live|test)_[A-Za-z0-9]{16,}/],
  ["Stripe webhook secret", /\bwhsec_[A-Za-z0-9]{24,}/],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ["OpenAI-style key", /\bsk-(proj-)?[A-Za-z0-9]{32,}/],
  ["Perplexity key", /\bpplx-[A-Za-z0-9]{24,}/],
  ["xAI key", /\bxai-[A-Za-z0-9]{24,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}/],
  ["Google OAuth secret", /\bGOCSPX-[0-9A-Za-z_-]{20,}/],
  ["AWS access key", /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["Shopify token", /\bshp(at|ca|pa|ss)_[a-fA-F0-9]{32}/],
  ["Resend key", /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/],
  ["Supabase service key", /\bsb_secret_[A-Za-z0-9_-]{20,}/],
  ["Private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["JSON Web Token", /\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/],
  ["Database URL with password", /postgres(ql)?:\/\/[^:\s/]+:(?!postgres@|local@)[^@\s/]{6,}@(?!localhost|127\.0\.0\.1)/],
];
const ALLOW = /secret-scan:allow/;

const staged = process.argv.includes("--staged");
const args = staged ? ["diff", "--cached", "--name-only", "--diff-filter=ACM"] : ["ls-files", "--cached", "--others", "--exclude-standard"];
const files = execFileSync("git", args, { encoding: "utf8" }).split("\n").filter(Boolean);
const found: string[] = [];
for (const file of files) {
  if (/(^|\/)\.env(\.|$)/.test(file) && !file.endsWith(".env.example")) found.push(`${file}: environment file must not be committed`);
  let text: string;
  try {
    if (statSync(file).size > 2_000_000) continue;
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  if (text.includes("\u0000")) continue;
  text.split("\n").forEach((line, i) => {
    if (ALLOW.test(line)) return;
    for (const [name, re] of RULES) if (re.test(line)) found.push(`${file}:${i + 1}: ${name}`);
  });
}
if (found.length) {
  console.error(`Possible secrets found:\n${found.join("\n")}\n\nIf one is real, rotate it now. Deleting the commit is not enough.`);
  process.exit(1);
}
console.log(`Secret scan passed (${files.length} files).`);
