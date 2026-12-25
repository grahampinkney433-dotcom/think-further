import type { TrackedBrand } from "./extract";
import { findMentions } from "./extract";
import { fold } from "./text";

export type Intent = "informational" | "commercial" | "transactional" | "navigational";
export type Funnel = "awareness" | "consideration" | "decision" | "retention";
const has = (t: string, re: string) => new RegExp(`(?<!\\p{L})(?:${re})(?!\\p{L})`, "u").test(t);
/** A first guess by rule, in plain English prompts. People can change it. */
export function classifyPrompt(text: string, brands: TrackedBrand[]): { branded: boolean; intent: Intent; funnel: Funnel } {
  const t = fold(text);
  const own = brands.filter((b) => b.kind !== "competitor");
  // People type brand names in lower case, so check a capitalised copy too.
  const titled = text.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
  const branded = findMentions(titled, own).mentions.length > 0;
  if (has(t, "cancel|refund|return my|how do i use|not working|help with|support|contact|track my order|warranty")) return { branded, intent: "navigational", funnel: "retention" };
  if (has(t, "buy|order|price|prices|pricing|cost|costs|cheap|cheapest|deal|deals|discount|coupon|near me|book|hire|quote|for sale|in stock|delivery|under £?\\$?\\d+"))
    return { branded, intent: "transactional", funnel: "decision" };
  if (has(t, "best|top|vs|versus|compare|comparison|alternative|alternatives|review|reviews|recommend|recommended|which|worth it|any good|better than|leading|good for"))
    return { branded, intent: "commercial", funnel: branded ? "decision" : "consideration" };
  if (branded && has(t, "login|log in|website|opening hours|address|phone")) return { branded, intent: "navigational", funnel: "retention" };
  return { branded, intent: "informational", funnel: branded ? "consideration" : "awareness" };
}
