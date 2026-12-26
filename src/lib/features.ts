import { integrations } from "./config";
import { optional } from "./env";

/** Built, but not yet proven with a real account. Take a name out of config/integrations.json, or put it in EARLY_FEATURES to try it on one server. */
export const comingSoon = (id: string): boolean => {
  const early = (optional("EARLY_FEATURES") ?? "").split(",").map((x) => x.trim());
  return (integrations.comingSoon as string[]).includes(id) && !early.includes("all") && !early.includes(id);
};
