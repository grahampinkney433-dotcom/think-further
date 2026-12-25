/** Only ever send people to a page inside this app. */
export const safeNext = (v: string | null | undefined, fallback = "/start"): string => (v && /^\/(?![/\\])/.test(v) && !/[\r\n]/.test(v) ? v : fallback);
export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? "";
