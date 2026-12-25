import { existsSync } from "node:fs";
import { migrate } from "./lib/migrate";

if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL");
const applied = await migrate(url, process.argv.includes("--reset"));
console.log(applied.length ? `Applied ${applied.join(", ")}` : "Database is up to date");
