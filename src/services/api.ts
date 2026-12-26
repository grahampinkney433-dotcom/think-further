import { z } from "zod";
import { plans } from "@/lib/config";
import { sha256 } from "@/lib/crypto";
import { db, type Row, type Session, withSession } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { messageOf, notFound, UserError } from "@/lib/errors";
import { isoDay } from "@/lib/format";
import { log } from "@/lib/log";
import { type Ctx, scopedContext } from "./context";
import { OPERATIONS } from "./operations";
import { spendMeter } from "./quota";
import { rateLimit } from "./ratelimit";

export type ApiSession = Extract<Session, { kind: "api" }>;
export type Key = { id: string; session: ApiSession };
const isUuid = (v: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export async function keyFrom(req: Request): Promise<Key> {
  const secret = /^Bearer\s+(alk_[\w-]{20,60})$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  const [k] = secret ? await db()`select * from api_keys where key_hash = ${sha256(secret)} and revoked_at is null` : [];
  if (!k) {
    await rateLimit("api_bad_key", req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown", 60, 600);
    throw new UserError("Send a valid API key in the Authorization header, as “Bearer alk_…”. Make one in Workspace settings.", 401, "unauthorised");
  }
  await rateLimit("api", k.id, plans.apiCallsPerMinute, 60);
  await db()`update api_keys set last_used_at = now() where id = ${k.id} and (last_used_at is null or last_used_at < now() - interval '1 minute')`;
  return { id: k.id, session: { kind: "api", organisationId: k.organisation_id, projectIds: k.project_ids, canWrite: k.scopes.includes("write") } };
}
export const keyProjects = (key: Key): Promise<Row[]> =>
  withSession(key.session, (tx) => tx`select id, name, domain, country, language, kind, created_at from projects where archived_at is null order by created_at`) as Promise<Row[]>;

/** Checks the project, the plan and the day's allowance before anything is read. A project the key cannot see looks like one that does not exist. */
export async function apiContext(key: Key, projectId: string): Promise<Ctx> {
  if (!isUuid(projectId)) throw notFound("That project");
  const ctx = await scopedContext(key.session, projectId, "api");
  const limit = ctx.access.plan.fairUse.apiCallsPerDay;
  await spendMeter(ctx, "api_calls", 1, limit, `Your plan includes ${limit.toLocaleString("en-GB")} API calls a day. The count starts again at midnight UTC.`, isoDay());
  return ctx;
}
export const jsonError = (e: unknown): Response => {
  const known = e instanceof UserError;
  if (!known) log("error", "api.failed", { reason: e instanceof Error ? (e.stack ?? e.message) : String(e) });
  const status = known ? e.status : 500;
  return Response.json(
    { error: { code: known ? e.code : "server_error", message: messageOf(e) } },
    { status, headers: { ...noStore, ...(status === 401 ? { "www-authenticate": "Bearer" } : status === 429 ? { "retry-after": "60" } : {}) } },
  );
};
export const noStore = { "cache-control": "private, no-store" };

/** The API's own description, made from the same list the API runs from. */
export function openApi(): Row {
  const paths: Row = {
    "/projects": {
      get: {
        operationId: "list_projects",
        summary: "Projects this key can see",
        responses: { 200: { description: "A list of projects", content: { "application/json": { schema: { type: "object" } } } } },
      },
    },
  };
  for (const o of OPERATIONS) {
    const path = `/projects/{project_id}/${o.path}`;
    const schema = z.toJSONSchema(o.input, { io: "input", unrepresentable: "any" }) as Row;
    const id = { name: "project_id", in: "path", required: true, schema: { type: "string", format: "uuid" } };
    paths[path] = {
      ...paths[path],
      [o.write ? "post" : "get"]: {
        operationId: o.name,
        summary: o.title,
        description: o.description,
        parameters: [
          id,
          ...(o.write
            ? []
            : Object.entries((schema.properties ?? {}) as Row).map(([name, s]) => ({
                name,
                in: "query",
                required: ((schema.required ?? []) as string[]).includes(name),
                description: s.description,
                schema: { ...s, description: undefined },
              }))),
        ],
        ...(o.write ? { requestBody: { required: true, content: { "application/json": { schema: { ...schema, $schema: undefined } } } } } : {}),
        responses: {
          200: { description: "Done", content: { "application/json": { schema: { type: "object" } } } },
          400: { description: "Something in the request was not right" },
          401: { description: "The key is missing or wrong" },
          402: { description: "The workspace has no live plan" },
          403: { description: "The key can only read" },
          404: { description: "Not found, or not visible to this key" },
          429: { description: "Too many requests, or a plan limit was reached" },
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Alugence AI Visibility API", version: "1.0.0", description: "Read your results and add prompts, tasks and notes. Dates are UTC." },
    servers: [{ url: appUrl("/api/v1") }],
    security: [{ key: [] }],
    components: { securitySchemes: { key: { type: "http", scheme: "bearer" } } },
    paths,
  };
}
