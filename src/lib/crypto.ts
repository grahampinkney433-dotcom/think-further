import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { env } from "./env";

/** Tokens and webhook URLs are sealed with a key that lives outside the database. */
const key = (): Buffer => {
  const k = Buffer.from(env("ENCRYPTION_KEY"), "base64");
  if (k.length !== 32) throw new Error("ENCRYPTION_KEY must be 32 bytes, base64 encoded");
  return k;
};
export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
}
export function open(sealed: string): string {
  if (!sealed.startsWith("v1.")) throw new Error("Unknown encryption version");
  const b = Buffer.from(sealed.slice(3), "base64");
  const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
export const sha256 = (v: string): string => createHash("sha256").update(v).digest("hex");
export const hmac = (secret: string, v: string): string => createHmac("sha256", secret).update(v).digest("hex");
export const token = (prefix: string, bytes = 24): string => `${prefix}_${randomBytes(bytes).toString("base64url")}`;
export const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
/** One-way reference for an email address or phone number, salted per project so records cannot be matched between customers. */
export const personHash = (projectId: string, value: string): string => hmac(env("PERSON_HASH_SALT"), `${projectId}:${value.trim().toLowerCase()}`);

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${scryptSync(password, salt, 32).toString("base64url")}`;
}
export function checkPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(".");
  return safeEqual(scryptSync(password, Buffer.from(salt, "base64url"), 32).toString("base64url"), hash);
}
/** Short-lived signed value, used for OAuth state and share-link sessions. */
export function sign(payload: object, ttlSeconds: number): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString("base64url");
  return `${body}.${hmac(env("ENCRYPTION_KEY"), body)}`;
}
export function verifySigned<T>(value: string): T | null {
  const [body, mac] = value.split(".");
  if (!body || !mac || !safeEqual(hmac(env("ENCRYPTION_KEY"), body), mac)) return null;
  const data = JSON.parse(Buffer.from(body, "base64url").toString()) as T & { exp: number };
  return data.exp > Date.now() / 1000 ? data : null;
}
