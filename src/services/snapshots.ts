import { sha256 } from "@/lib/crypto";
import { db, type Row } from "@/lib/db";

export async function snapshotByToken(token: string): Promise<Row | null> {
  const [s] = await db()`select * from snapshots where token_hash = ${sha256(token)}`;
  return s ?? null;
}
export async function snapshotSummary(token: string): Promise<{ brand: string; domain: string; country: string } | null> {
  const s = await snapshotByToken(token);
  return s ? { brand: s.brand, domain: s.domain, country: s.country } : null;
}
export async function claimSnapshot(token: string, organisationId: string): Promise<boolean> {
  const rows = await db()`update snapshots set organisation_id = ${organisationId} where token_hash = ${sha256(token)} and (organisation_id is null or organisation_id = ${organisationId}) returning id`;
  return rows.length > 0;
}
