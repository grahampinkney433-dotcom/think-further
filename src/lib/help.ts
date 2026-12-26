import { readFileSync } from "node:fs";
import { join } from "node:path";
import { plan, plans } from "./config";
import { number } from "./format";
import { GLOSSARY } from "./glossary";

export const HELP: { title: string; pages: [slug: string, name: string][] }[] = [
  {
    title: "Start here",
    pages: [
      ["start", "Getting started"],
      ["glossary", "Glossary"],
      ["methodology", "How we measure"],
    ],
  },
  {
    title: "Using the app",
    pages: [
      ["visibility", "Visibility"],
      ["prompts", "Prompts"],
      ["sources", "Sources"],
      ["revenue", "Revenue"],
      ["actions", "Actions"],
      ["workflows", "Workflows and routines"],
      ["content", "Content"],
      ["site", "Site"],
      ["edge-pages", "Pages for AI crawlers"],
      ["products", "Products"],
      ["reports", "Reports"],
      ["alerts", "Alerts"],
      ["assistant", "Ask Alugence"],
      ["settings", "Settings"],
    ],
  },
  {
    title: "Your account",
    pages: [
      ["team", "Your team"],
      ["billing", "Plans, credits and billing"],
      ["privacy", "Your data"],
    ],
  },
  {
    title: "Connect other tools",
    pages: [
      ["website-script", "The website script"],
      ["browser-extension", "Browser extension"],
      ["looker-studio", "Looker Studio"],
      ["mcp", "Your own AI assistant"],
      ["api", "REST API"],
      ["webhooks", "Webhooks"],
    ],
  },
];
const PAGES = new Map(HELP.flatMap((g) => g.pages));
export const isHelp = (slug: string): boolean => PAGES.has(slug);
export const helpName = (slug: string): string => PAGES.get(slug) ?? "Help";

/** The help page for wherever someone is in the app. */
export function helpFor(path: string): string {
  const [, area, , page = ""] = path.split("/");
  if (area === "o") return `/docs/${{ billing: "billing", team: "team", settings: "api", activity: "team" }[page] ?? "team"}`;
  if (area === "p") return `/docs/${page === "answers" ? "visibility" : isHelp(page) ? page : "start"}`;
  return "/docs";
}
/** Numbers come from the plan settings, so the help pages cannot fall behind them. */
const FILL: Record<string, () => string> = {
  "api-limits": () =>
    `| Plan | Calls a day |\n| --- | --- |\n${Object.values(plans.plans)
      .map((x) => `| ${x.name} | ${number(x.fairUse.apiCallsPerDay)} |`)
      .join("\n")}\n`,
  "api-minute": () => number(plans.apiCallsPerMinute),
  "trial-days": () => String(plans.trialDays),
  "trial-prompts": () => String(plan("trial").prompts),
  "starter-price": () => `$${plan("starter").priceUsd}`,
  "reminder-days": () => String(plans.trialReminderDaysBefore),
  "grace-days": () => String(plans.graceDays),
  "pause-days": () => String(plans.graceTrackingDays),
  "delete-days": () => String(plans.retentionDaysAfterCancel),
};
/** Written by us and kept in the repository. The app's own address replaces the example one. */
export function helpText(slug: string, app: string): string {
  let text = readFileSync(join(process.cwd(), "docs/help", `${slug}.md`), "utf8")
    .replaceAll("https://app.alugence.ai", app)
    .replace(/\{\{([\w-]+)\}\}/g, (_, k: string) => FILL[k]());
  if (slug === "glossary")
    for (const g of Object.values(GLOSSARY).sort((a, b) => a.term.localeCompare(b.term)))
      text += `\n## ${g.term}\n\n${g.short}\n${"formula" in g && g.formula ? `\nHow it is worked out: ${g.formula}\n` : ""}`;
  if (slug === "methodology") {
    text += "\n## Formulas\n\n| Measure | How it is worked out |\n| --- | --- |\n";
    for (const g of Object.values(GLOSSARY)) if (g.formula) text += `| ${g.term} | ${g.formula} |\n`;
  }
  return text;
}
