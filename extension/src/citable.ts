import { type CheckResult, checkPage } from "@/lib/page-checks";
import { parseRobots, type Robots, robotsAllow } from "@/lib/robots";
import { bots } from "./config";

export type Fetched = { status: number; headers: { get(n: string): string | null }; body: string; ms: number; redirected: boolean };
export type Verdict = {
  word: "yes" | "partly" | "no";
  line: string;
  score: number;
  problems: CheckResult[];
  passed: CheckResult[];
  hidden: number | null;
  bots: { name: string; by: string; does: string; allowed: boolean }[];
};

const DOES: Record<string, string> = { search: "Finds pages for answers", user: "Opens a page when someone asks", training: "Trains models" };
const SHOWN = ["Googlebot", "bingbot", "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "GPTBot", "ClaudeBot", "Google-Extended"];
const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Share of the words a person sees that are not in the page before scripts run. */
export function hiddenShare(seen: string, raw: string): number | null {
  const have = new Map<string, number>();
  for (const w of wordsOf(raw)) have.set(w, (have.get(w) ?? 0) + 1);
  const all = wordsOf(seen);
  if (all.length < 20) return null;
  let missing = 0;
  for (const w of all) {
    const n = have.get(w) ?? 0;
    if (n) have.set(w, n - 1);
    else missing++;
  }
  return missing / all.length;
}
/** The same page checks the app runs, worked out here in the browser. */
export function judge(i: { url: string; page: Fetched; robots: string | null; seen: string }): Verdict {
  const robots: Robots | null = i.robots === null ? null : parseRobots(i.robots);
  const r = checkPage({ url: i.url, status: i.page.status, headers: i.page.headers, body: i.page.body, ms: i.page.ms, redirects: i.page.redirected ? [i.url] : [], robots, inSitemap: null });
  const hidden = i.page.status === 200 ? hiddenShare(i.seen, r.page.text) : null;
  const path = new URL(i.url).pathname + new URL(i.url).search;
  const rank = { high: 0, medium: 1, low: 2 };
  const problems = r.checks.filter((c) => c.result !== "pass").sort((a, b) => Number(a.result === "warn") - Number(b.result === "warn") || rank[a.severity] - rank[b.severity]);
  if (hidden !== null && hidden > 0.3 && !problems.some((p) => p.id === "scripts"))
    problems.unshift({
      id: "scripts",
      area: "reading",
      label: "Words that need scripts",
      severity: "high",
      result: "fail",
      found: `${Math.round(hidden * 100)}% of the words you can see are missing until scripts run.`,
      fix: "Send the main text in the page's HTML. Most AI crawlers do not run scripts.",
    });
  const shut = problems.some((p) => p.result === "fail" && p.area === "access" && p.severity === "high");
  const serious = problems.filter((p) => p.result === "fail" && p.severity === "high").length;
  const word = shut ? "no" : serious || r.score < 70 ? "partly" : "yes";
  return {
    word,
    line: {
      yes: "AI assistants can reach, read and quote this page.",
      partly: "AI assistants can reach this page, but something makes it harder to read or quote.",
      no: "Something stops AI assistants using this page.",
    }[word],
    score: r.score,
    problems,
    passed: r.checks.filter((c) => c.result === "pass"),
    hidden,
    bots: SHOWN.flatMap((name) => {
      const b = bots.find((x) => x.token === name);
      return b ? [{ name, by: b.operator, does: DOES[b.purpose] ?? "", allowed: !robots || robotsAllow(robots, name, path).allowed }] : [];
    }),
  };
}
