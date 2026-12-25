/** docs/parity.json is the source; this writes docs/PARITY.md from it and fails if a row is missing, malformed or points at a file that is not there. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

type Row = { id: string; feature: string; seenIn: string; status: "todo" | "in progress" | "done" | "blocked"; files: string[]; tests: string[]; note: string };
const rows = JSON.parse(readFileSync("docs/parity.json", "utf8")) as Row[];
const errors: string[] = [];
const specIds = [...readFileSync("docs/SPEC.md", "utf8").matchAll(/^\| (P\d\d) \|/gm)].map((m) => m[1]);
for (const id of [...specIds, "D1", "D2", "D3", "D4", "D5", "D6", "D7"]) if (!rows.some((r) => r.id === id)) errors.push(`${id} is missing`);
for (const r of rows) {
  if (!["todo", "in progress", "done", "blocked"].includes(r.status)) errors.push(`${r.id}: bad status ${r.status}`);
  if (r.status === "done" && (!r.files.length || !r.tests.length)) errors.push(`${r.id}: done needs a file and a test`);
  if (r.status === "blocked" && !r.note) errors.push(`${r.id}: blocked needs a reason`);
  for (const f of [...r.files, ...r.tests]) if (!existsSync(f)) errors.push(`${r.id}: ${f} does not exist`);
}
const count = (s: Row["status"]) => rows.filter((r) => r.status === s).length;
const code = (list: string[]) => list.map((f) => `\`${f}\``).join("<br>");
const md = `# Parity

Generated from \`docs/parity.json\` by \`npm run parity\`. Edit the JSON, not this file.

**${count("done")} done, ${count("blocked")} blocked, ${count("in progress")} in progress, ${count("todo")} to do.**

- **done**: works end to end on data that does not need an outside account, with a passing test.
- **blocked**: built and tested against responses written from the provider's documentation, but not yet proven with a real account, or not possible for the reason given.

P01 to P59 and D1 to D7 come from the spec. P60 onwards were added in Phase 0 after re-checking the market; sources are at the end.

| ID | Feature | Seen in | Status | Built in | Proved by | Note |
|---|---|---|---|---|---|---|
${rows.map((r) => `| ${r.id} | ${r.feature} | ${r.seenIn} | ${r.status} | ${code(r.files)} | ${code(r.tests)} | ${r.note} |`).join("\n")}

${readFileSync("docs/parity-sources.md", "utf8")}`;
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
writeFileSync("docs/PARITY.md", md);
console.log(`Parity: ${count("done")} done, ${count("blocked")} blocked, ${count("in progress")} in progress, ${count("todo")} to do.`);
