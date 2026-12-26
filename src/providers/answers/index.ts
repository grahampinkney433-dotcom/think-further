import { engine, LIVE_ENGINES, providers } from "@/lib/config";
import { brightdata } from "./brightdata";
import { dataforseo } from "./dataforseo";
import { claude, grok, perplexity } from "./direct";
import type { AnswerProvider } from "./types";

const PROVIDERS: Record<string, AnswerProvider> = { dataforseo, brightdata, perplexity, claude, grok };
/** An engine with no compliant provider has route "slot" in config/engines.json. Adding one means adding an adapter here. */
export const providerFor = (engineId: string): AnswerProvider | null => {
  const route = engine(engineId).route;
  // The backup takes over from DataForSEO only when it is turned on in config/providers.json and has its keys.
  return PROVIDERS[route === "dataforseo" && providers.brightdata.enabled && brightdata.ready() ? "brightdata" : route] ?? null;
};
/** An answer is collected from whoever was asked for it, even if the main provider has changed since. */
export const providerById = (id: string | null): AnswerProvider | null => (id ? (PROVIDERS[id] ?? null) : null);
export const engineReady = (engineId: string): boolean => providerFor(engineId)?.ready() ?? false;
export const readyEngines = (): string[] => LIVE_ENGINES.filter((e) => engineReady(e.id)).map((e) => e.id);
export type * from "./types";
