/** Checks the settings of an environment: node --env-file=your.env --import tsx scripts/launch-check.ts. Costs nothing and changes nothing. */
import { existsSync } from "node:fs";
import { closeDb } from "../src/lib/db";
import { readiness } from "../src/services/readiness";

if (!process.env.APP_ENV && existsSync(".env.local")) process.loadEnvFile(".env.local");
const checks = await readiness();
for (const c of checks) console.log(`${c.state.padEnd(9)} ${c.name}: ${c.detail}`);
const missing = checks.filter((c) => c.state === "missing");
console.log(missing.length ? `\n${missing.length} to do before launch.` : "\nReady to launch.");
await closeDb();
process.exit(missing.length ? 1 : 0);
