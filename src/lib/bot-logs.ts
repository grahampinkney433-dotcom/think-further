import { bots } from "./config";

export type LogLine = { at: Date; userAgent: string; ip: string; path: string; status: number; referrer: string };
export type Bot = (typeof bots)[number];
/** Longest name first, so "Applebot-Extended" is not read as "Applebot". */
const BY_LENGTH = [...bots].filter((b) => !b.robotsOnly).sort((a, b) => b.token.length - a.token.length);
export const botIn = (userAgent: string): Bot | undefined => {
  const ua = userAgent.toLowerCase();
  return BY_LENGTH.find((b) => ua.includes(b.token.toLowerCase()));
};

/** Names each service uses for the same thing. Compared in lower case, with nested names joined by dots. */
const NAMES = {
  at: ["edgestarttimestamp", "edgeendtimestamp", "reqtimesec", "timestamp", "datetime", "time", "start_time", "@timestamp", "proxy.timestamp"],
  userAgent: ["clientrequestuseragent", "cs(user-agent)", "httprequest.useragent", "proxy.useragent", "user_agent", "useragent", "request_user_agent", "http_user_agent", "ua"],
  ip: ["clientip", "c-ip", "httprequest.remoteip", "proxy.clientip", "client_ip", "clip", "cliip", "remote_addr", "ip", "client"],
  path: ["clientrequesturi", "clientrequestpath", "cs-uri-stem", "httprequest.requesturl", "proxy.path", "reqpath", "request_uri", "url", "path", "uri"],
  status: ["edgeresponsestatus", "sc-status", "httprequest.status", "proxy.statuscode", "statuscode", "status_code", "response_status", "status"],
  referrer: ["clientrequestreferer", "cs(referer)", "httprequest.referer", "proxy.referer", "request_referer", "http_referer", "referer", "referrer"],
} as const;

function flatten(o: Record<string, unknown>, prefix = "", out: Record<string, unknown> = {}, depth = 0): Record<string, unknown> {
  for (const [k, v] of Object.entries(o)) {
    const key = (prefix + k).toLowerCase();
    if (v && typeof v === "object" && !Array.isArray(v) && depth < 3) flatten(v as Record<string, unknown>, `${key}.`, out, depth + 1);
    else if (!(key in out)) out[key] = Array.isArray(v) ? v[0] : v;
  }
  return out;
}
/** Seconds, milliseconds, microseconds, nanoseconds or a written date. */
export function readTime(v: unknown): Date | null {
  const s = String(v ?? "").trim();
  if (/^\d{9,}(\.\d+)?$/.test(s)) {
    let n = Number(s);
    while (n > 1e11 * 50) n /= 1000;
    return new Date(n < 1e11 ? n * 1000 : n);
  }
  const clf = s.match(/^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}:\d{2}:\d{2}) ?([+-]\d{4})?$/);
  const t = Date.parse(clf ? `${clf[1]} ${clf[2]} ${clf[3]} ${clf[4]} ${clf[5] ?? "+0000"}` : s);
  return Number.isFinite(t) ? new Date(t) : null;
}
const decoded = (s: string) => {
  try {
    return /%[0-9a-f]{2}/i.test(s) ? decodeURIComponent(s) : s;
  } catch {
    return s;
  }
};
function fromFields(f: Record<string, unknown>): LogLine | null {
  const get = (k: keyof typeof NAMES) => {
    for (const n of NAMES[k]) if (f[n] !== undefined && f[n] !== null && f[n] !== "") return f[n];
    return "";
  };
  const at = f.date && f.time && !/[T ]/.test(String(f.date)) ? readTime(`${f.date}T${f.time}Z`) : readTime(get("at"));
  const userAgent = decoded(String(get("userAgent")));
  if (!at || !userAgent || userAgent === "-") return null;
  let path = String(get("path") || "/");
  if (/^https?:\/\//.test(path)) path = path.replace(/^https?:\/\/[^/]+/, "") || "/";
  const dash = (v: unknown) => (String(v) === "-" ? "" : String(v));
  // The query is dropped. It can hold personal data and the reports do not need it.
  return {
    at,
    userAgent: userAgent.slice(0, 500),
    ip: dash(get("ip")).split(",")[0].trim(),
    path: path.split(/[?#]/)[0].slice(0, 500) || "/",
    status: Number(get("status")) || 0,
    referrer: decoded(dash(get("referrer"))).slice(0, 500),
  };
}
const COMBINED = /^(\S+) \S+ \S+ \[([^\]]+)\] "(?:\S+) (\S+)[^"]*" (\d{3}) \S+ "([^"]*)" "([^"]*)"/;
/** Reads JSON, JSON lines, W3C tables such as CloudFront's, and the usual web server format. */
export function readLogs(body: string): { lines: LogLine[]; unread: number } {
  const lines: LogLine[] = [];
  let unread = 0;
  const add = (l: LogLine | null) => (l ? lines.push(l) : unread++);
  const text = body.replace(/^\uFEFF/, "").trim();
  const fromJson = (v: any) => {
    const list = Array.isArray(v) ? v : Array.isArray(v?.logs) ? v.logs : Array.isArray(v?.entries) ? v.entries : [v];
    for (const x of list) {
      if (typeof x === "string") add(lineOf(x));
      else if (x && typeof x === "object") add(fromFields(flatten(x)));
      else unread++;
    }
  };
  let columns: string[] | null = null;
  const lineOf = (s: string): LogLine | null => {
    const m = s.match(COMBINED);
    if (m) return fromFields({ ip: m[1], time: m[2], path: m[3], status: m[4], referer: m[5], user_agent: m[6] });
    if (columns) {
      const cells = s.split(/\t/).length > 3 ? s.split(/\t/) : s.split(/ +/);
      return fromFields(Object.fromEntries(columns.map((c, i) => [c, cells[i]])));
    }
    return null;
  };
  if (/^[[{]/.test(text)) {
    try {
      fromJson(JSON.parse(text));
      return { lines, unread };
    } catch {
      // Not one document, so read it line by line.
    }
  }
  for (const raw of text.split(/\r?\n/)) {
    const s = raw.trim();
    if (!s) continue;
    if (/^#Fields:/i.test(s)) columns = s.slice(8).trim().toLowerCase().split(/\s+/);
    else if (s.startsWith("#")) continue;
    else if (s.startsWith("{")) {
      try {
        fromJson(JSON.parse(s));
      } catch {
        unread++;
      }
    } else add(lineOf(s));
  }
  return { lines, unread };
}
