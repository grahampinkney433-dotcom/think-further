type Level = "info" | "warn" | "error";
const SENSITIVE = /(token|secret|password|authorization|cookie|email|key)/i;
const clean = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SENSITIVE.test(k) ? "[hidden]" : x]));
export function log(level: Level, event: string, detail: Record<string, unknown> = {}): void {
  if (process.env.LOG_LEVEL === "silent") return;
  const safe = clean(detail);
  console[level](JSON.stringify({ at: new Date().toISOString(), level, event, ...safe }));
  if (level === "error") (globalThis as { reportError_?: (e: string, d: Record<string, unknown>) => void }).reportError_?.(event, safe); // set in src/instrumentation.ts
}
