import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";

export async function migrate(connection: string, fresh = false): Promise<string[]> {
  if (fresh && !/@(localhost|127\.0\.0\.1)[:/]/.test(connection)) throw new Error("A reset only works on a local database");
  const sql = postgres(connection, { max: 1, onnotice: () => {} });
  try {
    if (fresh) await sql.unsafe("drop schema if exists app cascade; drop schema public cascade; create schema public;");
    await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
    const done = new Set((await sql`select name from schema_migrations`).map((r) => r.name));
    const applied: string[] = [];
    for (const file of readdirSync("supabase/migrations")
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      if (done.has(file)) continue;
      await sql.begin(async (tx) => {
        await tx.unsafe(readFileSync(`supabase/migrations/${file}`, "utf8"));
        await tx`insert into schema_migrations (name) values (${file})`;
      });
      applied.push(file);
    }
    return applied;
  } finally {
    await sql.end();
  }
}
