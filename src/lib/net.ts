import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Agent, fetch as send } from "undici";
import { isProduction, optional } from "./env";
import { UserError } from "./errors";

/** True for loopback, private, link-local, carrier-grade, multicast, metadata and reserved ranges, in IPv4 and IPv6. */
export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (v !== 6) return true;
  const groups = expand(ip);
  if (!groups) return true;
  const [g0, g1] = groups;
  const embedded = groups.slice(0, 5).every((g) => g === 0) && (groups[5] === 0xffff || groups[5] === 0);
  if (embedded) return groups[5] === 0 && groups[6] === 0 ? true : isPrivateIp(v4(groups[6], groups[7]));
  if (g0 === 0x64 && g1 === 0xff9b) return true;
  if (g0 === 0x2002) return isPrivateIp(v4(g1, groups[2]));
  return (g0 & 0xe000) !== 0x2000 || (g0 === 0x2001 && (g1 === 0 || g1 === 0xdb8));
}
const v4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
function expand(ip: string): number[] | null {
  let s = ip.split("%")[0];
  const dotted = s.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [, a, b, c, d] = dotted.map(Number);
    s = `${s.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const all = s.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return all.length === 8 ? all.map((g) => Number.parseInt(g || "0", 16)) : null;
}

const refuse = () => new UserError("That address cannot be used. Enter a public website address.");
/** Resolves a host and pins the connection to the checked address, so DNS cannot change between the check and the request. */
async function pinned(url: URL): Promise<Agent> {
  if (!/^https?:$/.test(url.protocol) || (url.port && !["80", "443", "8443"].includes(url.port)) || url.username) throw refuse();
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const found = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await lookup(host, { all: true }).catch(() => {
        throw new UserError(`We could not find ${host}.`);
      });
  if (!found.length || found.some((a) => isPrivateIp(a.address))) throw refuse();
  return new Agent({
    connect: { lookup: (_h: string, o: { all?: boolean }, cb: any) => (o.all ? cb(null, found) : cb(null, found[0].address, found[0].family)), timeout: 10_000 },
    headersTimeout: 15_000,
    bodyTimeout: 15_000,
  });
}

export type Fetched = { url: string; status: number; headers: Headers; body: string; redirects: string[]; ms: number };
type FetchOptions = { method?: string; headers?: Record<string, string>; body?: string; maxBytes?: number; maxRedirects?: number; timeoutMs?: number };

/** The only way this app fetches an address a customer typed. Every redirect is checked again. */
export async function safeFetch(input: string, o: FetchOptions = {}): Promise<Fetched> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw refuse();
  }
  const mock = isProduction() ? undefined : optional("MOCK_BASE_URL");
  const redirects: string[] = [];
  const started = Date.now();
  for (;;) {
    const fake = mock && /\.example$/.test(url.hostname);
    const agent = fake ? undefined : await pinned(url);
    const target = fake ? `${mock}/site/${url.hostname}${url.pathname}${url.search}` : url.href;
    try {
      const res = await send(target, {
        method: o.method ?? "GET",
        body: o.body,
        dispatcher: agent,
        redirect: "manual",
        signal: AbortSignal.timeout(o.timeoutMs ?? 20_000),
        headers: { "user-agent": "AlugenceBot/1.0 (+https://alugence.ai/bot)", accept: "text/html,application/xhtml+xml,*/*;q=0.8", ...o.headers },
      });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel();
        if (redirects.length >= (o.maxRedirects ?? 5)) throw new UserError("That address redirects too many times.");
        url = new URL(location, url);
        redirects.push(url.href);
        continue;
      }
      const max = o.maxBytes ?? 3_000_000;
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of res.body ?? []) {
        size += (chunk as Uint8Array).length;
        if (size > max) break;
        chunks.push(chunk as Uint8Array);
      }
      return { url: url.href, status: res.status, headers: res.headers as unknown as Headers, body: Buffer.concat(chunks).toString("utf8"), redirects, ms: Date.now() - started };
    } catch (e) {
      if (e instanceof UserError) throw e;
      throw new UserError(`We could not reach ${url.hostname}. ${/timeout|abort/i.test(String(e)) ? "It took too long to answer." : "Check the address and try again."}`);
    } finally {
      await agent?.close().catch(() => {});
    }
  }
}
