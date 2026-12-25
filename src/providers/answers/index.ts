import { engine, LIVE_ENGINES } from "@/lib/config";
import { dataforseo } from "./dataforseo";
import { claude, grok, perplexity } from "./direct";
import type { AnswerProvider } from "./types";

const PROVIDERS: Record<string, AnswerProvider> = { dataforseo, perplexity, claude, grok };
/** An engine with no compliant provider has route "slot" in config/engines.json. Adding one means adding an adapter here. */
export const providerFor = (engineId: string): AnswerProvider | null => PROVIDERS[engine(engineId).route] ?? null;
export const engineReady = (engineId: string): boolean => providerFor(engineId)?.ready() ?? false;
export const readyEngines = (): string[] => LIVE_ENGINES.filter((e) => engineReady(e.id)).map((e) => e.id);
export type * from "./types";
