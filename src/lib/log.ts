type Level = "info" | "warn" | "error";
const SENSITIVE = /(token|secret|password|authorization|cookie|email|key)/i;
const clean = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SENSITIVE.test(k) ? "[hidden]" : x]));
export function log(level: Level, event: string, detail: Record<string, unknown> = {}): void {
  if (process.env.LOG_LEVEL === "silent") return;
  console[level](JSON.stringify({ at: new Date().toISOString(), level, event, ...clean(detail) }));
}
