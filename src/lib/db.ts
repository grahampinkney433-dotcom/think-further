import postgres from "postgres";
import { env } from "./env";

export type Row = Record<string, any>;
export type Tx = postgres.TransactionSql;
export type Sql = postgres.Sql | postgres.TransactionSql;

const globalDb = globalThis as unknown as { __db?: postgres.Sql };

/** The service connection. It owns the tables, so row-level security does not apply. Jobs and webhooks only. */
export function db(): postgres.Sql {
  if (!globalDb.__db) {
    globalDb.__db = postgres(env("DATABASE_URL"), {
      max: Number(process.env.DATABASE_POOL ?? 10),
      prepare: false, // works behind Supabase's transaction pooler
      idle_timeout: 20,
      onnotice: () => {},
      types: {
        numeric: { to: 1700, from: [1700], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
        bigint: { to: 20, from: [20], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
        date: { to: 1082, from: [1082], serialize: (x: unknown) => (x instanceof Date ? x.toISOString().slice(0, 10) : String(x)), parse: (x: string) => x },
      },
    });
  }
  return globalDb.__db;
}

export type Session =
  | { kind: "user"; userId: string }
  | { kind: "api"; organisationId: string; projectIds: string[] | null; canWrite: boolean }
  | { kind: "share"; organisationId: string; projectId: string };

/** Runs `fn` in a transaction as the restricted role, so every query inside is bound by row-level security. */
export async function withSession<T>(session: Session, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const settings: Record<string, string> = { "app.user_id": "", "app.org_id": "", "app.project_ids": "", "app.can_write": "" };
  if (session.kind === "user") settings["app.user_id"] = session.userId;
  else {
    settings["app.org_id"] = session.organisationId;
    const ids = session.kind === "share" ? [session.projectId] : session.projectIds;
    if (ids) settings["app.project_ids"] = `{${ids.join(",")}}`;
    if (session.kind === "api" && session.canWrite) settings["app.can_write"] = "1";
  }
  return db().begin(async (tx) => {
    await tx`select set_config(key, value, true) from jsonb_each_text(${tx.json(settings)})`;
    await tx`set local role app_user`;
    return fn(tx);
  }) as Promise<T>;
}

export const asUser = <T>(userId: string, fn: (tx: Tx) => Promise<T>) => withSession({ kind: "user", userId }, fn);
export const asService = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => db().begin(fn) as Promise<T>;

/** One caller at a time per key, for the length of the transaction. */
export const lock = (tx: Tx, key: string) => tx`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`;

export const json = (tx: Sql, value: unknown) => tx.json(value as postgres.JSONValue);

export async function closeDb(): Promise<void> {
  await globalDb.__db?.end({ timeout: 5 });
  globalDb.__db = undefined;
}
