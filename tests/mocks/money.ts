/** Made-up trading data for tests and the demo. The same day always gives the same orders. */
import { addDays } from "../../src/lib/format";
import { rng, WORLD } from "./world";

export type FakeOrder = {
  id: string;
  at: string;
  day: string;
  source: "ai" | "organic" | "paid" | "direct" | "email" | "social";
  engine: string | null;
  referrer: string | null;
  landing: string;
  customer: number;
  isNew: boolean;
  region: string;
  category: string;
  sku: string;
  title: string;
  quantity: number;
  total: number;
  refunded: number;
  cost: number;
  heard: string | null;
  tracked: boolean;
};
const REFERRERS: Record<string, string> = {
  chatgpt: "https://chatgpt.com/",
  perplexity: "https://www.perplexity.ai/",
  gemini: "https://gemini.google.com/",
  copilot: "https://copilot.microsoft.com/",
  claude: "https://claude.ai/",
};
const site = `https://${WORLD.brand.domain}`;
const PAGES = ["/subscriptions", "/products/fb-esp-250", "/shop", "/", "/products/fb-dec-250"];
export function ordersOn(day: string, growth = 0.5): FakeOrder[] {
  const r = rng(`orders:${day}`);
  const week = new Date(`${day}T12:00:00Z`).getUTCDay();
  const n = 10 + Math.floor(r() * 5) + (week === 0 || week === 6 ? 4 : 0);
  return Array.from({ length: n }, (_, i) => {
    const x = r();
    const ai = 0.03 + 0.07 * growth;
    const source = x < ai ? "ai" : x < 0.42 ? "organic" : x < 0.6 ? "paid" : x < 0.82 ? "direct" : x < 0.93 ? "email" : "social";
    const e = r();
    const engine = source === "ai" ? (e < 0.66 ? "chatgpt" : e < 0.82 ? "perplexity" : e < 0.92 ? "gemini" : "copilot") : null;
    const p = WORLD.products[Math.floor(r() ** 1.3 * WORLD.products.length)];
    const quantity = 1 + Math.floor(r() * (source === "ai" ? 4 : 3));
    const total = Math.round(p.price * quantity * 100) / 100;
    const isNew = r() < (source === "ai" ? 0.72 : source === "email" ? 0.05 : 0.45);
    const landing = PAGES[Math.floor(r() * (source === "ai" ? 3 : 5))];
    const h = r();
    const heard =
      h > 0.35
        ? null
        : engine
          ? r() < 0.75
            ? { chatgpt: "ChatGPT", perplexity: "Perplexity", gemini: "Gemini", copilot: "Microsoft Copilot" }[engine as "chatgpt"]
            : "Google search"
          : source === "direct" && r() < 0.16
            ? "chat gpt told me about you"
            : r() < 0.5
              ? "Google search"
              : "A friend or colleague";
    const hh = String(8 + Math.floor(r() * 12)).padStart(2, "0");
    return {
      id: `${day.replace(/-/g, "")}${String(i).padStart(2, "0")}`,
      day,
      at: `${day}T${hh}:15:00Z`,
      source,
      engine,
      referrer: engine ? REFERRERS[engine] : source === "organic" ? "https://www.google.com/" : source === "social" ? "https://www.instagram.com/" : null,
      landing: `${site}${landing}${engine === "chatgpt" ? "?utm_source=chatgpt.com" : source === "paid" ? "?gclid=abc&utm_medium=cpc&utm_source=google" : source === "email" ? "?utm_medium=email&utm_source=newsletter" : ""}`,
      customer: isNew ? 100_000 + Number(day.slice(5).replace("-", "")) * 100 + i : Math.floor(r() * 400),
      isNew,
      region: r() < 0.86 ? "GB" : r() < 0.6 ? "IE" : "FR",
      category: p.sku === "FB-SUB-M" ? "Subscription" : "Beans",
      sku: p.sku,
      title: p.title,
      quantity,
      total,
      refunded: r() < 0.03 ? total : 0,
      cost: Math.round(p.price * 0.45 * 100) / 100,
      heard,
      tracked: r() < 0.92, // the analytics tool misses visitors who refuse cookies
    };
  });
}
export function ordersBetween(from: string, to: string, growth: (day: string) => number = () => 0.5): FakeOrder[] {
  const out: FakeOrder[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(...ordersOn(d, growth(d)));
  return out;
}
export const GROUPS = { ai: "AI Assistant", organic: "Organic Search", paid: "Paid Search", direct: "Direct", email: "Email", social: "Organic Social" };
export const sessionsFor = (source: string, orders: number, day: string): number =>
  Math.round((orders + 1) * ({ ai: 22, organic: 38, paid: 34, direct: 26, email: 20, social: 70 }[source] ?? 30) * (0.9 + 0.2 * rng(`sessions:${source}:${day}`)()));
export type FakeQuery = { query: string; clicks: number; impressions: number; position: number };
export function searchesOn(day: string, growth = 0.5): FakeQuery[] {
  const r = rng(`search:${day}`);
  const season = 1 + 0.2 * Math.sin(Date.parse(day) / 86_400_000 / 30);
  const list: [string, number, number][] = [
    ["fernbrook coffee", 34 + 34 * growth, 1.2],
    ["fernbrook subscription", 9 + 11 * growth, 1.4],
    ["best coffee subscription uk", 14, 6.2],
    ["fresh coffee beans online", 11, 8.4],
    ["how much does a coffee subscription cost", 6, 5.1],
    ["what is the best decaf coffee in the uk", 5, 7.3],
    ["which coffee beans are best for espresso at home", 7, 9.8],
    ["can you freeze coffee beans", 8, 11.2],
    ["coffee gifts", 4, 14.1],
  ]; // prettier-ignore
  return list.map(([query, clicks, position]) => {
    const c = Math.max(0, Math.round(clicks * season * (0.85 + 0.3 * r())));
    return { query, clicks: c, impressions: Math.round(c * (position < 2 ? 2.2 : 14) + 5), position };
  });
}
export const AD_TERMS = [
  { term: "coffee subscription uk", campaign: "Subscriptions", clicks: 640, impressions: 9200, cost: 812.4, conversions: 31, value: 1054 },
  { term: "best espresso beans", campaign: "Beans", clicks: 410, impressions: 7100, cost: 451, conversions: 12, value: 288 },
  { term: "fernbrook coffee", campaign: "Brand", clicks: 520, impressions: 1500, cost: 146.2, conversions: 58, value: 1420 },
  { term: "decaf coffee beans", campaign: "Beans", clicks: 220, impressions: 5200, cost: 236.5, conversions: 5, value: 118 },
  { term: "office coffee machine rental", campaign: "Beans", clicks: 95, impressions: 2600, cost: 188.1, conversions: 0, value: 0 },
  { term: "coffee advent calendar", campaign: "Gifts", clicks: 150, impressions: 3300, cost: 120.75, conversions: 9, value: 311 },
];
