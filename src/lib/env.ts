/** Environment access in one place. Optional keys return undefined so features can say plainly that they are not connected. */
const read = (key: string): string | undefined => {
  const v = process.env[key];
  return v && v.trim() !== "" ? v.trim() : undefined;
};
export const env = (key: string): string => {
  const v = read(key);
  if (!v) throw new Error(`Missing environment variable ${key}`);
  return v;
};
export const optional = read;
export const has = (...keys: string[]): boolean => keys.every((k) => read(k) !== undefined);
export const appUrl = (path = ""): string => `${read("APP_URL") ?? "http://localhost:3000"}${path}`;
export const marketingUrl = (path = ""): string => `${read("MARKETING_URL") ?? "https://alugence.ai"}${path}`;
export const isProduction = (): boolean => read("APP_ENV") === "production";
