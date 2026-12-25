import { referrers } from "./config";
import { domainOf } from "./domains";
import { fold } from "./text";

export const CHANNELS = { ai: "AI assistants", organic: "Organic search", paid: "Paid", direct: "Direct", referral: "Other websites", email: "Email", social: "Social", other: "Other" } as const;
export type Channel = keyof typeof CHANNELS;
export type Visit = { channel: Channel; engine: string | null };
export const ENGINE_LABELS: Record<string, string> = { google_ai: "Google AI answers", other_ai: "Another AI assistant", meta_ai: "Meta AI", copilot: "Microsoft Copilot" };

const HOSTS = referrers.hosts as Record<string, string>;
const UTM = referrers.utmSources as Record<string, string>;
const PAID = /^(cpc|ppc|cpm|cpv|cpa|paid.*|display|retargeting|shopping)$/;
const SEARCH = /(^|\.)(google|bing|duckduckgo|ecosia|yahoo|yandex|baidu|qwant|brave|startpage)\./;
const SOCIAL = /(^|\.)(facebook|instagram|twitter|t\.co|x\.com|linkedin|lnkd|pinterest|tiktok|youtube|reddit|threads|snapchat)\b/;

const urlOf = (v: string | null | undefined): URL | null => {
  if (!v) return null;
  try {
    return new URL(/^[\w-]+:\/\//.test(v) ? v : v.startsWith("/") ? `https://x.invalid${v}` : `https://${v}`);
  } catch {
    return null;
  }
};
export const engineOfHost = (host: string): string | null => HOSTS[host.toLowerCase()] ?? HOSTS[host.toLowerCase().replace(/^www\./, "")] ?? null;
export const engineOfSource = (source: string | null | undefined): string | null => {
  const s = (source ?? "").trim().toLowerCase();
  return s ? (UTM[s] ?? engineOfHost(s)) : null;
};
/** A landing page without its query string, so no personal data or tracking code is kept. */
export const pathOf = (v: string | null | undefined): string | null => {
  const u = urlOf(v);
  return u ? u.pathname.replace(/\/+$/, "").slice(0, 300) || "/" : null;
};

/** Where a visit came from. An AI assistant that sent a paid click counts as paid, not as AI. */
export function classifyVisit(v: { referrer?: string | null; landing?: string | null; source?: string | null; medium?: string | null; site?: string }): Visit {
  const land = urlOf(v.landing);
  const source = v.source || land?.searchParams.get("utm_source") || "";
  const medium = (v.medium || land?.searchParams.get("utm_medium") || "").toLowerCase();
  const from = urlOf(v.referrer);
  const host = from?.hostname.toLowerCase() ?? "";
  if (PAID.test(medium) || ["gclid", "gbraid", "wbraid", "msclkid"].some((k) => land?.searchParams.has(k))) return { channel: "paid", engine: null };
  const engine = engineOfSource(source) ?? (host ? engineOfHost(host) : null);
  if (engine) return { channel: "ai", engine };
  if (/^e-?mail$|newsletter/.test(medium) || /klaviyo|mailchimp|newsletter/.test(source.toLowerCase())) return { channel: "email", engine: null };
  if (/social/.test(medium) || SOCIAL.test(host)) return { channel: "social", engine: null };
  if (medium === "organic" || SEARCH.test(host)) return { channel: "organic", engine: null };
  if (!host && !source) return { channel: "direct", engine: null };
  if (v.site && host && domainOf(host) === v.site) return { channel: "direct", engine: null };
  return { channel: host || medium === "referral" ? "referral" : "other", engine: null };
}

/** Maps Google Analytics' default channel names to ours. */
export function channelOfGroup(group: string): Channel {
  const g = group.toLowerCase();
  if (g === "ai assistant") return "ai";
  if (/^paid|cross-network|display|audio/.test(g)) return "paid";
  if (/^organic (search|shopping)/.test(g)) return "organic";
  if (/social|video/.test(g)) return "social";
  if (g === "direct") return "direct";
  if (g === "email") return "email";
  if (g === "referral" || g === "affiliates") return "referral";
  return "other";
}

const OPTIONS = referrers.declaredOptions as Record<string, string>;
const WORDS = Object.entries(referrers.declaredKeywords as Record<string, string>).sort((a, b) => b[0].length - a[0].length);
export const DECLARED_OPTIONS = [...Object.keys(OPTIONS), "Google search", "Social media", "A friend or colleague", "An advert", "Somewhere else"];
/** Reads an answer to "How did you hear about us?". Free text is matched on whole words. */
export function classifyDeclared(answer: string): { engine: string | null; isAi: boolean } {
  const direct = Object.entries(OPTIONS).find(([k]) => fold(k) === fold(answer.trim()));
  if (direct) return { engine: direct[1], isAi: true };
  const text = ` ${fold(answer).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const hit = WORDS.find(([w]) => text.includes(` ${w} `));
  return hit ? { engine: hit[1], isAi: true } : { engine: null, isAi: false };
}

export type Span = { low: number; high: number };
export type Assumptions = { click: Span; conversion: Span; orderValue: Span };
/** Demand × gap × click rate × conversion rate × order value. Always a range. */
export const worth = (demand: number, part: number, a: Assumptions): Span => ({
  low: demand * part * a.click.low * a.conversion.low * a.orderValue.low,
  high: demand * part * a.click.high * a.conversion.high * a.orderValue.high,
});
export const addSpans = (list: Span[]): Span => list.reduce((s, x) => ({ low: s.low + x.low, high: s.high + x.high }), { low: 0, high: 0 });

// ---------- does visibility move the business? ----------
export type Week = { visibility: number | null; holdout: number | null; outcome: number; control: number };
export type Influence = { state: "not_enough"; why: string } | { state: "no_link" | "link"; weeks: number; perPoint: Span; explained: Span; holdoutMoves: boolean };
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
const slope = (x: number[], y: number[]): number => {
  const mx = mean(x),
    my = mean(y);
  const d = x.reduce((s, v) => s + (v - mx) ** 2, 0);
  return d === 0 ? 0 : x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / d;
};
/** Moving-block bootstrap: resamples runs of weeks, because neighbouring weeks are alike. The seed is fixed so a page shows the same answer twice. */
function interval(x: number[], y: number[], rounds = 1000): Span {
  let seed = 42;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const block = Math.max(2, Math.round(x.length ** (1 / 3)));
  const found: number[] = [];
  for (let r = 0; r < rounds; r++) {
    const a: number[] = [],
      b: number[] = [];
    while (a.length < x.length) {
      const at = Math.floor(next() * (x.length - block + 1));
      for (let i = at; i < at + block && a.length < x.length; i++) {
        a.push(x[i]);
        b.push(y[i]);
      }
    }
    found.push(slope(a, b));
  }
  found.sort((p, q) => p - q);
  return { low: found[Math.floor(rounds * 0.025)], high: found[Math.ceil(rounds * 0.975) - 1] };
}
/**
 * Compares week-to-week changes in visibility with the next week's change in an outcome, such as branded searches.
 * The control series (searches without the brand name) takes out seasons and market swings. Holdout prompts, which nobody worked on,
 * should not show the same pattern. If they do, something else is moving both and we say there is no clear link.
 */
export function influence(weeks: Week[], minWeeks: number): Influence {
  const ok = weeks.filter((w) => w.visibility !== null && w.outcome > 0 && w.control > 0);
  if (ok.length < minWeeks) return { state: "not_enough", why: `This needs ${minWeeks} full weeks of visibility and search data. You have ${ok.length}.` };
  const y = ok.map((w) => Math.log(w.outcome / w.control));
  const dy = y.slice(2).map((v, i) => v - y[i + 1]); // change into week t+1
  const dv = (pick: (w: Week) => number) => ok.slice(1, -1).map((w, i) => (pick(w) - pick(ok[i])) * 100); // change into week t, in points
  const dx = dv((w) => w.visibility as number);
  const spread = Math.sqrt(mean(dx.map((v) => (v - mean(dx)) ** 2)));
  if (spread < 0.5) return { state: "not_enough", why: "Your visibility has hardly moved, so there is nothing to compare with yet." };
  const perPoint = interval(dx, dy);
  const hasHoldout = ok.every((w) => w.holdout !== null);
  const h = hasHoldout
    ? interval(
        dv((w) => w.holdout as number),
        dy,
      )
    : null;
  const holdoutMoves = Boolean(h && (h.low > 0 || h.high < 0));
  const gain = ((ok[ok.length - 1].visibility as number) - (ok[0].visibility as number)) * 100;
  const change = (s: number) => Math.exp(s * gain) - 1;
  const ends = [change(perPoint.low), change(perPoint.high)].sort((a, b) => a - b);
  return { state: perPoint.low > 0 && !holdoutMoves ? "link" : "no_link", weeks: ok.length, perPoint, explained: { low: ends[0], high: ends[1] }, holdoutMoves };
}
