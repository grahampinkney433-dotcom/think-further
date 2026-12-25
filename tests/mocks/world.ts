/** A made-up market for tests, local development and the labelled demo workspace. Every name and domain here is fictional. */
export const WORLD = {
  brand: { name: "Fernbrook Coffee", domain: "fernbrook.example", aliases: ["Fernbrook"] },
  competitors: [
    { name: "Old Quay Roasters", domain: "oldquay.example", strength: 0.62 },
    { name: "Kettle Lane", domain: "kettlelane.example", strength: 0.48 },
    { name: "Brightbean", domain: "brightbean.example", strength: 0.36 },
    { name: "Moorland Coffee Co", domain: "moorlandcoffee.example", strength: 0.24 },
  ],
  sources: [
    { url: "https://www.dailygrindreview.example/best-coffee-subscriptions", title: "The best coffee subscriptions, tested", weight: 0.7 },
    { url: "https://www.reddit.com/r/coffee_example/comments/abc/best_uk_roaster", title: "Best UK roaster right now?", weight: 0.5 },
    { url: "https://www.youtube.com/watch?v=example1234", title: "I tried 7 coffee subscriptions", weight: 0.3 },
    { url: "https://www.trustpilot.com/review/oldquay.example", title: "Old Quay Roasters reviews", weight: 0.3 },
    { url: "https://en.wikipedia.org/wiki/Coffee_roasting", title: "Coffee roasting", weight: 0.2 },
    { url: "https://homebarista.example/guides/espresso-beans", title: "How to choose espresso beans", weight: 0.4 },
  ],
  products: [
    { sku: "FB-ESP-250", title: "Fernbrook House Espresso 250g", price: 9.5 },
    { sku: "FB-FIL-250", title: "Fernbrook Morning Filter 250g", price: 9 },
    { sku: "FB-SUB-M", title: "Fernbrook Monthly Subscription", price: 17 },
    { sku: "FB-DEC-250", title: "Fernbrook Evening Decaf 250g", price: 10 },
  ],
  prompts: [
    "best coffee subscription in the uk",
    "where can I buy fresh roasted coffee beans online",
    "best espresso beans for home",
    "is fernbrook coffee any good",
    "best decaf coffee beans uk",
    "coffee gift ideas under £30",
    "fernbrook coffee vs old quay roasters",
    "ethical coffee roasters in the uk",
    "how much does a coffee subscription cost",
    "best filter coffee for beginners",
  ],
};

export function rng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

export type MadeAnswer = {
  markdown: string;
  citations: { url: string; title: string }[];
  fanout: string[];
  products: { title: string; price: number; currency: string; merchant: string; url: string }[];
  ads: { title: string; snippet: string; url: string; advertiser: string }[];
  places: { title: string; address: string; url: string; rating: number }[];
  shown: boolean;
};

const PRAISE = [
  "roasts to order and posts within a day",
  "is known for clear tasting notes and fair prices",
  "gets consistently good reviews for freshness",
  "has a flexible subscription you can pause",
];
const GRUMBLE = ["can be slow to deliver at busy times", "costs more than most of its rivals", "has a small range"];

/** `strength` is how likely the own brand is to appear, so the demo can show a change over time. */
export function makeAnswer(prompt: string, engine: string, day: string, strength = 0.45): MadeAnswer {
  const r = rng(`${prompt.toLowerCase()}|${engine}|${day}`);
  const p = prompt.toLowerCase();
  const named = (n: string) => p.includes(n.toLowerCase().split(" ")[0]);
  const all = [{ ...WORLD.brand, strength }, ...WORLD.competitors];
  const picked = all.filter((b) => named(b.name) || r() < b.strength).map((b) => ({ b, k: r() - b.strength * 0.6 }));
  picked.sort((x, y) => x.k - y.k);
  const lines = picked.map(({ b }, i) => {
    const bad = r() < 0.22;
    const said = bad ? GRUMBLE[Math.floor(r() * GRUMBLE.length)] : PRAISE[Math.floor(r() * PRAISE.length)];
    const pick = i === 0 && !bad ? " This is the one I'd recommend for most people." : "";
    return `${i + 1}. **${b.name}** ${said}.${pick}`;
  });
  const cited = WORLD.sources.filter((s) => r() < s.weight).map(({ url, title }) => ({ url, title }));
  for (const { b } of picked)
    if (r() < (b.domain === WORLD.brand.domain ? 0.45 : 0.35)) cited.push({ url: `https://www.${b.domain}/${p.includes("subscription") ? "subscriptions" : "shop"}`, title: `${b.name} shop` });
  const own = picked.some(({ b }) => b.name === WORLD.brand.name);
  const claim = own ? (r() < 0.25 ? `\n\nFernbrook Coffee's monthly subscription costs £12.` : `\n\nFernbrook Coffee's monthly subscription costs £17.`) : "";
  const shop = /buy|gift|beans|subscription/.test(p);
  return {
    markdown: picked.length
      ? `Here are good options for "${prompt}":\n\n${lines.join("\n")}${claim}\n\nPrices and stock change, so check before you buy.`
      : `It depends on your taste and budget. Look for a recent roast date, clear tasting notes and a roaster that posts quickly.`,
    citations: cited,
    fanout: [`${p} reviews`, `${p} ${day.slice(0, 4)}`, ...(shop ? [`${p} price comparison`] : [])],
    products:
      shop && engine === "chatgpt"
        ? WORLD.products
            .filter(() => r() < 0.4)
            .map((x) => ({
              title: x.title,
              price: r() < 0.2 ? x.price + 2 : x.price,
              currency: "GBP",
              merchant: r() < 0.7 ? "Fernbrook Coffee" : "Bean Basket",
              url: `https://www.fernbrook.example/products/${x.sku.toLowerCase()}`,
            }))
        : [],
    ads:
      shop && engine === "chatgpt" && r() < 0.3
        ? [{ title: "Fresh coffee, first bag half price", snippet: "Roasted this week. Cancel any time.", url: "https://www.brightbean.example/offer", advertiser: "Brightbean" }]
        : [],
    places: /near me|in (leeds|london|manchester)/.test(p) ? [{ title: "Fernbrook Coffee Bar", address: "1 Example Street", url: "https://www.fernbrook.example/bar", rating: 4.6 }] : [],
    shown: engine !== "ai_overviews" || r() < 0.8,
  };
}
