import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, closeDb, db, withSession } from "@/lib/db";
import { addPrompt, makeTenant, makeUser, type Tenant } from "./helpers";

let a: Tenant;
let b: Tenant;
const SKIP = new Set(["schema_migrations"]);

/** Fills every project table with one row for tenant B, using the column types to make up values. */
async function fillEverything(t: Tenant): Promise<string[]> {
  const tables = await db()`select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p') and not c.relispartition`;
  const filled: string[] = [];
  await db().begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    for (const { name } of tables) {
      if (SKIP.has(name) || ["organisations", "projects", "members", "profiles"].includes(name)) continue;
      const columns =
        await tx`select column_name as c, udt_name as t, is_nullable = 'NO' as req, column_default is not null or is_identity = 'YES' as def from information_schema.columns where table_schema = 'public' and table_name = ${name}`;
      if (!columns.some((c) => c.c === "organisation_id")) continue;
      const checks = await tx`select pg_get_constraintdef(oid) as d from pg_constraint where conrelid = ${name}::regclass and contype = 'c'`;
      const row: Record<string, unknown> = {};
      for (const c of columns) {
        if (c.c === "organisation_id") row[c.c] = t.orgId;
        else if (c.c === "project_id") row[c.c] = t.projectId;
        else if (c.req && !c.def) {
          const allowed = checks.map((k) => k.d as string).find((d) => d.includes(`(${c.c} = ANY`));
          const option = allowed?.match(/'([^']+)'/)?.[1];
          if (option) row[c.c] = option;
          else if (c.t === "uuid") row[c.c] = randomUUID();
          else if (c.t === "date") row[c.c] = new Date().toISOString().slice(0, 10);
          else if (c.t === "timestamptz") row[c.c] = new Date();
          else if (c.t.startsWith("_")) row[c.c] = [];
          else if (c.t === "jsonb") row[c.c] = tx.json({});
          else if (c.t === "numeric") row[c.c] = 0.9;
          else if (["int4", "int8"].includes(c.t)) row[c.c] = 25;
          else if (c.t === "bool") row[c.c] = true;
          else row[c.c] = `secret-${randomUUID()}`;
        }
      }
      await tx`insert into ${tx(name)} ${tx(row)} on conflict do nothing`;
      filled.push(name);
    }
  });
  return filled;
}

beforeAll(async () => {
  a = await makeTenant("Tenant A", { plan: "growth" });
  b = await makeTenant("Tenant B", { plan: "growth" });
});
afterAll(closeDb);

describe("tenant isolation", () => {
  it("hides every one of tenant B's rows, in every table, from tenant A", async () => {
    const tables = await fillEverything(b);
    expect(tables.length).toBeGreaterThan(50);
    for (const session of [
      { kind: "user" as const, userId: a.userId },
      { kind: "api" as const, organisationId: a.orgId, projectIds: null, canWrite: true },
      { kind: "share" as const, organisationId: a.orgId, projectId: a.projectId },
    ])
      for (const table of tables) {
        const seen = await withSession(session, (tx) => tx`select 1 from ${tx(table)} where organisation_id = ${b.orgId}`).catch((e) => {
          expect(String(e)).toContain("permission denied");
          return [];
        });
        expect(seen, `${session.kind} read ${table}`).toHaveLength(0);
      }
  });

  it("stops tenant A writing, changing or deleting tenant B's rows", async () => {
    await expect(asUser(a.userId, (tx) => tx`insert into prompts (organisation_id, project_id, text, country) values (${b.orgId}, ${b.projectId}, 'planted prompt', 'GB')`)).rejects.toThrow(
      /row-level security/,
    );
    // Claiming the row is mine but pointing at B's project fails too.
    await expect(asUser(a.userId, (tx) => tx`insert into prompts (organisation_id, project_id, text, country) values (${a.orgId}, ${b.projectId}, 'planted prompt', 'GB')`)).rejects.toThrow();
    const id = await addPrompt(b, "best thing for B");
    expect(await asUser(a.userId, (tx) => tx`update prompts set text = 'changed' where id = ${id} returning id`)).toHaveLength(0);
    expect(await asUser(a.userId, (tx) => tx`delete from prompts where id = ${id} returning id`)).toHaveLength(0);
    expect(await asUser(a.userId, (tx) => tx`update organisations set name = 'x' where id = ${b.orgId} returning id`)).toHaveLength(0);
  });

  it("keeps a client member inside the projects they were given and out of person-level tables", async () => {
    const client = await makeUser("client");
    const [second] = await db()`insert into projects (organisation_id, name, domain) values (${b.orgId}, 'Second', 'second.example') returning id`;
    await db()`insert into members (organisation_id, user_id, role, project_ids) values (${b.orgId}, ${client}, 'client', ${[second.id]})`;
    const projects = await asUser(client, (tx) => tx`select id from projects`);
    expect(projects.map((p) => p.id)).toEqual([second.id]);
    for (const table of ["leads", "orders", "integrations", "api_keys", "audit_log"]) expect(await asUser(client, (tx) => tx`select 1 from ${tx(table)}`), table).toHaveLength(0);
    await expect(asUser(client, (tx) => tx`insert into prompts (organisation_id, project_id, text, country) values (${b.orgId}, ${second.id}, 'client prompt', 'GB')`)).rejects.toThrow(
      /row-level security/,
    );
  });

  it("limits API keys to their projects and to reading unless they may write", async () => {
    const readOnly = { kind: "api" as const, organisationId: b.orgId, projectIds: [b.projectId], canWrite: false };
    expect((await withSession(readOnly, (tx) => tx`select id from projects`)).map((p) => p.id)).toEqual([b.projectId]);
    await expect(withSession(readOnly, (tx) => tx`insert into prompts (organisation_id, project_id, text, country) values (${b.orgId}, ${b.projectId}, 'api prompt', 'GB')`)).rejects.toThrow(
      /row-level security/,
    );
  });

  it("shows a shared raw answer only through the tenant's own answer row", async () => {
    const day = new Date().toISOString().slice(0, 10);
    const [raw] =
      await db()`insert into raw_answers (answered_on, share_key, engine, surface, country, language, answered_at, text, markdown) values (${day}, 'k', 'chatgpt', 'Interface', 'GB', 'en', now(), 't', 't') returning id`;
    const prompt = await addPrompt(b, "shared answer prompt");
    await db()`insert into answers (answered_on, organisation_id, project_id, prompt_id, raw_answer_id, engine, country) values (${day}, ${b.orgId}, ${b.projectId}, ${prompt}, ${raw.id}, 'chatgpt', 'GB')`;
    expect(await asUser(b.userId, (tx) => tx`select id from raw_answers where id = ${raw.id}`)).toHaveLength(1);
    expect(await asUser(a.userId, (tx) => tx`select id from raw_answers where id = ${raw.id}`)).toHaveLength(0);
  });

  it("does not let the app role touch billing state, costs or platform settings", async () => {
    for (const q of [
      "update subscriptions set status = 'active'",
      "insert into credit_ledger (organisation_id, period, action, credits) values (gen_random_uuid(), now(), 'x', -100)",
      "select * from cost_ledger",
      "update platform_flags set value = 'true'",
      "update profiles set is_platform_admin = true",
      "update organisations set is_demo = true",
    ])
      await expect(
        asUser(a.userId, (tx) => tx.unsafe(q)),
        q,
      ).rejects.toThrow(/permission denied/);
  });

  it("refuses direct reads of a partition", async () => {
    const [p] = await db()`select relname from pg_class where relispartition and relkind = 'r' and relname like 'answers_%' limit 1`;
    await expect(asUser(a.userId, (tx) => tx`select * from ${tx(p.relname)}`)).rejects.toThrow(/permission denied/);
  });

  it("keeps raw answers immutable", async () => {
    await expect(db()`update raw_answers set text = 'edited'`).rejects.toThrow(/immutable/);
    await expect(db()`delete from raw_answers`).rejects.toThrow(/immutable/);
  });

  it("always leaves an owner, and only an owner can make owners", async () => {
    await expect(asUser(a.userId, (tx) => tx`delete from members where user_id = ${a.userId}`)).rejects.toThrow(/at least one owner/);
    const admin = await makeUser("admin");
    await db()`insert into members (organisation_id, user_id, role) values (${a.orgId}, ${admin}, 'admin')`;
    await expect(asUser(admin, (tx) => tx`update members set role = 'owner' where user_id = ${admin}`)).rejects.toThrow(/Only an owner/);
  });
});
