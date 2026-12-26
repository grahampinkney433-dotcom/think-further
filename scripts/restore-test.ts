/** Proves that a backup can be restored: dumps a database, restores it into an empty one, compares every table, and checks that tenant rules survived.
 *  Usage: SOURCE_DATABASE_URL=… TARGET_SERVER_URL=… npm run restore-test. The target must be local or a scratch server. It never writes to the source. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const source = process.env.SOURCE_DATABASE_URL ?? process.env.DATABASE_URL;
if (!source) throw new Error("Set SOURCE_DATABASE_URL");
const server = process.env.TARGET_SERVER_URL ?? "postgres://postgres@127.0.0.1:54329/postgres";
const NAME = "alugence_restore_test";
const target = new URL(server);
target.pathname = `/${NAME}`;
if (new URL(source).pathname === target.pathname) throw new Error("The source and target are the same database");

const run = (cmd: string, args: string[]) => {
  const started = Date.now();
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr.split("\n").slice(0, 5).join(" ")}`);
  return ((Date.now() - started) / 1000).toFixed(1);
};
/** A row count and one hash per table. Rows are hashed one by one and added up, so their order does not matter. */
async function prints(url: string): Promise<{ tables: Map<string, string>; policies: number; unprotected: string[] }> {
  const sql = postgres(url, { max: 4, onnotice: () => {} });
  try {
    const names = (
      await sql`select c.relname as n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r','p') and not c.relispartition order by 1`
    ).map((r) => r.n as string);
    const tables = new Map<string, string>();
    for (const n of names) {
      const [r] = await sql`select count(*) as n, coalesce(sum(('x' || substr(md5(t::text), 1, 12))::bit(48)::bigint::numeric), 0) as h from ${sql(n)} t`;
      tables.set(n, `${r.n}:${r.h}`);
    }
    const [{ policies }] = await sql`select count(*)::int as policies from pg_policies where schemaname = 'public'`;
    const unprotected = (
      await sql`select c.relname as n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r','p') and not c.relispartition and not c.relrowsecurity`
    ).map((r) => r.n as string);
    return { tables, policies, unprotected };
  } finally {
    await sql.end();
  }
}

const dir = mkdtempSync(join(tmpdir(), "restore-"));
const file = join(dir, "backup.dump");
const admin = postgres(server, { max: 1, onnotice: () => {} });
try {
  const before = await prints(source);
  const dumped = run("pg_dump", ["--format=custom", "--no-owner", "--schema=public", "--schema=app", `--file=${file}`, source]);
  await admin.unsafe(`drop database if exists ${NAME}`);
  await admin.unsafe(`create database ${NAME}`);
  const clean = postgres(target.href, { max: 1, onnotice: () => {} });
  await clean.unsafe("drop schema public cascade");
  await clean.end();
  const restored = run("pg_restore", ["--no-owner", "--exit-on-error", "--jobs=4", `--dbname=${target.href}`, file]);
  const after = await prints(target.href);
  const wrong = [...before.tables].filter(([n, h]) => after.tables.get(n) !== h).map(([n, h]) => `${n}: ${h} became ${after.tables.get(n) ?? "missing"}`);
  if (after.policies !== before.policies) wrong.push(`policies: ${before.policies} became ${after.policies}`);
  if (after.unprotected.length) wrong.push(`no row-level security on ${after.unprotected.join(", ")}`);
  const rows = [...before.tables.values()].reduce((s, v) => s + Number(v.split(":")[0]), 0);
  console.log(`Backed up in ${dumped} s (${(statSync(file).size / 1e6).toFixed(1)} MB), restored in ${restored} s.`);
  console.log(`${before.tables.size} tables, ${rows.toLocaleString("en-GB")} rows, ${before.policies} access rules.`);
  if (wrong.length) throw new Error(`The copy differs:\n${wrong.join("\n")}`);
  console.log("The copy matches the original.");
} finally {
  await admin.unsafe(`drop database if exists ${NAME} with (force)`);
  await admin.end();
  rmSync(dir, { recursive: true, force: true });
}
