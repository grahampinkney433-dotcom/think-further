export class ProviderError extends Error {
  constructor(
    readonly provider: string,
    message: string,
    readonly status = 0,
    readonly retryable = false,
  ) {
    super(`${provider}: ${message}`);
    this.name = "ProviderError";
  }
}
type Options = { method?: string; headers?: Record<string, string>; body?: unknown; raw?: string; form?: Record<string, string>; timeoutMs?: number; retries?: number };
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** JSON over HTTP for provider APIs: a timeout, and retries only for errors that waiting can fix. */
export async function requestJson<T = any>(provider: string, url: string, o: Options = {}): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", ...o.headers };
  let body: string | undefined;
  if (o.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(o.form).toString();
  } else if (o.raw !== undefined) body = o.raw;
  else if (o.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(o.body);
  }
  const method = o.method ?? (body === undefined ? "GET" : "POST");
  const retries = o.retries ?? (method === "GET" ? 2 : 0);
  for (let attempt = 0; ; attempt++) {
    let failure: ProviderError;
    try {
      const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(o.timeoutMs ?? 30_000) });
      const text = await res.text();
      if (res.ok) return (text ? JSON.parse(text) : null) as T;
      const wait = Number(res.headers.get("retry-after"));
      failure = new ProviderError(provider, `HTTP ${res.status} ${text.slice(0, 200)}`, res.status, res.status === 429 || res.status >= 500);
      if (failure.retryable && attempt < retries && wait > 0 && wait <= 10) await sleep(wait * 1000);
    } catch (e) {
      failure = new ProviderError(provider, e instanceof Error ? e.message : String(e), 0, true);
    }
    if (!failure.retryable || attempt >= retries) throw failure;
    await sleep(300 * 2 ** attempt);
  }
}
/** Runs work over a list with a ceiling on how much happens at once. */
export async function pool<T, R>(items: T[], size: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}
