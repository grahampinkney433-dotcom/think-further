import { sources } from "./config";
import { domainOf, hostOf, isUnder } from "./domains";
import { fold, plainText, type Span, sentenceAt } from "./text";

export type TrackedBrand = { id: string; kind: string; name: string; aliases: string[]; domains: string[]; context_words: string[]; exclude_phrases: string[] };
export type Mention = { brandId: string; position: number; occurrences: number; first: number; quote: string; spans: Span[] };

const COMMON = new Set(sources.commonWords);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const family = (b: TrackedBrand) => (b.kind === "competitor" ? b.id : "own");

/** "Marks & Spencer" also finds "Marks and Spencer"; "Coca-Cola" also finds "Coca Cola". */
function pattern(name: string): string {
  return fold(name.trim())
    .split(/[\s-]+/)
    .map((w) => (w === "&" || w === "and" ? "(?:&|and)" : escapeRe(w)))
    .join("[\\s-]+");
}
/** A one-word name that is also an everyday word needs more proof than its spelling. */
export const isAmbiguous = (name: string): boolean => !/\s/.test(name.trim()) && COMMON.has(fold(name.trim()));

type Hit = Span & { brand: TrackedBrand };
function hitsFor(brand: TrackedBrand, text: string, folded: string, bold: Set<string>): Hit[] {
  const names = [...new Set([brand.name, ...brand.aliases].map((n) => n.trim()).filter((n) => n.length > 1))];
  const hits: Hit[] = [];
  const contexts = brand.context_words.map(fold).filter(Boolean);
  const hasContext = contexts.length > 0 && contexts.some((c) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(c)}(?![\\p{L}\\p{N}])`, "u").test(folded));
  for (const name of names) {
    const single = !/[\s-]/.test(name);
    const acronym = single && name.length <= 4 && name === name.toUpperCase() && /\p{L}/u.test(name);
    const capital = /^\p{Lu}/u.test(name);
    const risky = isAmbiguous(name);
    for (const m of folded.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${pattern(name)}(?![\\p{L}\\p{N}])`, "gu"))) {
      const start = m.index,
        end = start + m[0].length;
      const seen = text.slice(start, end);
      if (acronym && seen !== name) continue;
      if (single && capital && seen === seen.toLowerCase()) continue; // "next", not "Next"
      if (contexts.length && !hasContext) continue;
      if (risky && !contexts.length) {
        const lead = text.slice(0, start);
        const opensSentence = /(?:^|[.!?:\n•|]["'(]?\s*|\d\.\s*)$/.test(lead);
        if (opensSentence && !bold.has(fold(seen)) && !/^(?:'s|\s*(?:\(|–|-|:|is\b|has\b|offers\b|sells\b))/.test(folded.slice(end))) continue;
      }
      hits.push({ start, end, brand });
    }
  }
  for (const d of brand.domains.map(fold))
    for (const m of folded.matchAll(new RegExp(`(?<![\\p{L}\\p{N}@-])(?:www\\.)?${escapeRe(d)}(?![\\p{L}\\p{N}-]|\\.\\p{L})`, "gu"))) hits.push({ start: m.index, end: m.index + m[0].length, brand });
  return hits;
}

/** Finds every tracked brand in an answer by rule, with where it came in the order of brands named. */
export function findMentions(markdown: string, brands: TrackedBrand[]): { text: string; mentions: Mention[] } {
  const text = plainText(markdown);
  let folded = fold(text);
  const bold = new Set([...markdown.matchAll(/(?:\*\*|__)([^*_\n]{2,60}?)(?:\*\*|__)|^#{1,6}\s+(.+)$/gm)].map((m) => fold((m[1] ?? m[2]).replace(/[:.]$/, "").trim())));
  for (const phrase of brands.flatMap((b) => b.exclude_phrases)) if (phrase.trim()) folded = folded.replace(new RegExp(escapeRe(fold(phrase.trim())), "g"), (m) => " ".repeat(m.length));
  const all = brands.flatMap((b) => hitsFor(b, text, folded, bold)).sort((a, b) => a.start - b.start || b.end - a.end);
  // Where names of two different companies overlap, the longer name wins. Within one family, both count.
  const kept = all.filter((h) => !all.some((o) => family(o.brand) !== family(h.brand) && o.start < h.end && h.start < o.end && o.end - o.start > h.end - h.start));
  const byBrand = new Map<string, Hit[]>();
  for (const h of kept) {
    const list = byBrand.get(h.brand.id) ?? [];
    if (!list.some((x) => x.start < h.end && h.start < x.end)) list.push(h);
    byBrand.set(h.brand.id, list);
  }
  const main = [...byBrand].filter(([, hs]) => hs[0].brand.kind === "own" || hs[0].brand.kind === "competitor").sort((a, b) => a[1][0].start - b[1][0].start);
  const mentions = [...byBrand].map(([brandId, hs]) => {
    const first = hs[0].start;
    const rank = main.findIndex(([id]) => id === brandId);
    return {
      brandId,
      first,
      position: rank >= 0 ? rank + 1 : main.filter(([, x]) => x[0].start < first).length + 1,
      occurrences: hs.length,
      quote: sentenceAt(text, first),
      spans: hs.map(({ start, end }) => ({ start, end })),
    };
  });
  return { text, mentions: mentions.sort((a, b) => a.position - b.position || a.first - b.first) };
}

export type SourceType = "owned" | "competitor" | "editorial" | "review" | "forum" | "video" | "reference" | "marketplace" | "other";
export const SOURCE_TYPES: SourceType[] = ["owned", "competitor", "editorial", "review", "forum", "video", "reference", "marketplace", "other"];
export type ClassifiedSource = { host: string; domain: string; type: SourceType; brandId: string | null };

export function classifySource(url: string, brands: TrackedBrand[]): ClassifiedSource | null {
  const host = hostOf(url);
  const domain = domainOf(url);
  if (!host || !domain) return null;
  const owner = brands.find((b) => b.domains.some((d) => isUnder(host, d)));
  if (owner) return { host, domain, type: owner.kind === "competitor" ? "competitor" : "owned", brandId: owner.id };
  for (const type of ["video", "forum", "review", "reference", "marketplace", "editorial"] as const) if (sources[type].some((d) => isUnder(host, d))) return { host, domain, type, brandId: null };
  const path = new URL(url).pathname.toLowerCase();
  return { host, domain, type: new RegExp(sources.editorialPath).test(path) ? "editorial" : "other", brandId: null };
}
export const SOURCE_NAMES: Record<string, string> = {
  owned: "Your site",
  competitor: "Competitor",
  editorial: "Articles",
  review: "Review sites",
  forum: "Forums",
  video: "Video",
  reference: "Reference",
  marketplace: "Shops",
  other: "Other",
};
