import type { Series } from "@/components/chart";
import type { Evidence, Tone } from "@/components/ui";
import { engineName } from "@/lib/config";
import { SOURCE_NAMES } from "@/lib/extract";
import { money, number, percent, plural } from "@/lib/format";
import { type Rate, trend } from "@/lib/metrics";
import { clip } from "@/lib/text";
import { corrections } from "./accuracy";
import type { Ctx } from "./context";
import { annotations, breakdown, type Filter, METRIC_LABELS, type Metric, promptTable, series, summary } from "./measure";
import { whatChanged } from "./news";
import { recommendations } from "./recommend";
import { cut, headline, overview } from "./revenue";
import { citationGap, sourceTable, sourceTypes } from "./sources";

/**
 * A block is one finished piece of a dashboard or report, with every number already worked out and worded.
 * The web page, the PDF, the email and the shared link all draw the same blocks, so they can never disagree.
 */
export type Item = { label: string; value: string; detail?: string; evidence?: Evidence; tone?: Tone };
export type Body =
  | { type: "stats"; items: Item[] }
  | { type: "line"; format: "percent" | "number" | "score"; series: Series[]; notes: { day: string; text: string }[] }
  | { type: "table"; head: string[]; rows: string[][]; own?: number[] }
  | { type: "list"; items: { label?: string; tone?: Tone; text: string; detail?: string }[]; ordered?: boolean }
  | { type: "text"; text: string }
  | { type: "empty"; text: string };
export type Block = { key: string; title: string; note?: string; evidence?: Evidence; href?: string; wide?: boolean; body: Body };

export type Widget = { key: WidgetKey; metric?: Metric; text?: string; title?: string };
type Def = { name: string; help: string; money?: boolean; metric?: boolean; load: (ctx: Ctx, f: Filter, w: Widget) => Promise<Block | null> };

const move = (now: Rate, was?: Rate | null): { detail: string; tone: Tone } => {
  const t = was ? trend(now, was) : null;
  if (!t?.certain) return { detail: was?.value == null ? `${number(now.k)} of ${number(now.n)} answers` : "No clear change", tone: "neutral" };
  return { detail: `${t.direction === "up" ? "Up" : "Down"} ${Math.abs(Math.round(t.change * 100))} points`, tone: t.direction === "up" ? "good" : "bad" };
};
const none = (key: string, title: string, text: string): Block => ({ key, title, body: { type: "empty", text } });
const NO_ANSWERS = "No answers in these dates yet.";
const METRIC_FORMAT = (m: Metric): "percent" | "number" | "score" => (m === "score" ? "score" : m === "sentiment" || m === "averagePosition" ? "number" : "percent");
const typeName = (t: string): string => SOURCE_NAMES[t] ?? t;

const DEFS = {
  headline: {
    name: "The main numbers",
    help: "Alugence Score, mention rate, citation rate and recommendation rate",
    load: async (ctx, f) => {
      const s = await summary(ctx, f);
      const o = s.own;
      if (!o || !s.hasData) return none("headline", "The main numbers", NO_ANSWERS);
      const r = (label: string, k: "mentionRate" | "citationRate" | "recommendationRate" | "shareOfVoice"): Item => ({
        label,
        value: percent(o.now[k].value),
        evidence: "Observed",
        ...move(o.now[k], o.previous?.[k]),
      });
      const was = o.previous?.score;
      return {
        key: "headline",
        title: "The main numbers",
        note: `From ${number(o.now.validAnswers)} answers.`,
        wide: true,
        body: {
          type: "stats",
          items: [
            { label: "Alugence Score", value: o.now.score === null ? "No data" : String(o.now.score), evidence: "Observed", detail: was == null ? "Out of 100" : `Was ${was}` },
            r("Mention rate", "mentionRate"),
            r("Citation rate", "citationRate"),
            r("Recommendation rate", "recommendationRate"),
          ],
        },
      };
    },
  },
  trend: {
    name: "A measure over time",
    help: "One line for you and one for each main competitor",
    metric: true,
    load: async (ctx, f, w) => {
      const metric = w.metric ?? "mentionRate";
      const [lines, notes] = await Promise.all([series(ctx, f, metric), annotations(ctx, f)]);
      const title = `${METRIC_LABELS[metric]} over time`;
      if (!lines.some((l) => l.points.some((p) => p.value !== null))) return none("trend", title, NO_ANSWERS);
      return {
        key: "trend",
        title,
        note: "Each point covers the seven days up to it.",
        evidence: "Observed",
        wide: true,
        body: {
          type: "line",
          format: METRIC_FORMAT(metric),
          series: [...lines].sort((a, b) => Number(b.own) - Number(a.own)).slice(0, 5),
          notes: notes.map((n) => ({ day: n.day, text: n.text })),
        },
      };
    },
  },
  competitors: {
    name: "You and your competitors",
    help: "Every tracked brand side by side",
    load: async (ctx, f) => {
      const s = await summary(ctx, f);
      if (!s.hasData) return none("competitors", "You and your competitors", NO_ANSWERS);
      const rows = s.brands.slice(0, 10);
      return {
        key: "competitors",
        title: "You and your competitors",
        evidence: "Observed",
        body: {
          type: "table",
          head: ["Brand", "Mention rate", "Share of voice", "Recommended", "Score"],
          own: rows.flatMap((b, i) => (b.brand.kind === "own" ? [i] : [])),
          rows: rows.map((b) => [
            b.brand.name,
            percent(b.now.mentionRate.value),
            percent(b.now.shareOfVoice.value),
            percent(b.now.recommendationRate.value),
            b.now.score === null ? "None" : String(b.now.score),
          ]),
        },
      };
    },
  },
  engines: {
    name: "By AI assistant",
    help: "How often each assistant names and links to you",
    load: async (ctx, f) => {
      const rows = await breakdown(ctx, f, "engine");
      if (!rows.length) return none("engines", "By AI assistant", NO_ANSWERS);
      return {
        key: "engines",
        title: "By AI assistant",
        evidence: "Observed",
        body: {
          type: "table",
          head: ["Assistant", "Mention rate", "Citation rate", "Named most often instead"],
          rows: rows
            .sort((a, b) => (b.own.mentionRate.value ?? 0) - (a.own.mentionRate.value ?? 0))
            .map((r) => [
              engineName(r.key),
              percent(r.own.mentionRate.value),
              percent(r.own.citationRate.value),
              r.leader ? `${r.leader.brand.name}, ${percent(r.leader.metrics.mentionRate.value)}` : "None",
            ]),
        },
      };
    },
  },
  topics: {
    name: "By topic",
    help: "Where you are strong and weak",
    load: async (ctx, f) => {
      const rows = await breakdown(ctx, f, "topic");
      if (!rows.length) return none("topics", "By topic", NO_ANSWERS);
      return {
        key: "topics",
        title: "By topic",
        evidence: "Observed",
        body: {
          type: "table",
          head: ["Topic", "Mention rate", "Recommended", "Named most often instead"],
          rows: rows
            .sort((a, b) => (b.own.mentionRate.value ?? 0) - (a.own.mentionRate.value ?? 0))
            .slice(0, 12)
            .map((r) => [
              r.key,
              percent(r.own.mentionRate.value),
              percent(r.own.recommendationRate.value),
              r.leader ? `${r.leader.brand.name}, ${percent(r.leader.metrics.mentionRate.value)}` : "None",
            ]),
        },
      };
    },
  },
  prompts: {
    name: "Prompts to work on",
    help: "The questions with the most to gain",
    load: async (ctx, f) => {
      const rows = (await promptTable(ctx, f)).filter((p) => p.metrics?.validAnswers).sort((a, b) => b.opportunity.score - a.opportunity.score);
      if (!rows.length) return none("prompts", "Prompts to work on", NO_ANSWERS);
      return {
        key: "prompts",
        title: "Prompts to work on",
        note: "Scored from demand, value, how often you are missing and how winnable each one is.",
        evidence: "Estimated",
        wide: true,
        body: {
          type: "table",
          head: ["Prompt", "You", "Strongest competitor", "Opportunity"],
          rows: rows
            .slice(0, 10)
            .map((p) => [clip(p.text, 110), percent(p.metrics?.mentionRate.value), p.leader ? `${p.leader.name}, ${percent(p.leader.rate)}` : "None", String(p.opportunity.score)]),
        },
      };
    },
  },
  sources: {
    name: "Websites AI links to",
    help: "The sources behind the answers",
    load: async (ctx, f) => {
      const t = await sourceTable(ctx, f, "domain", 10);
      if (!t.rows.length) return none("sources", "Websites AI links to", "No links in these answers yet.");
      return {
        key: "sources",
        title: "Websites AI links to",
        note: `From ${plural(t.total, "link")}.`,
        evidence: "Observed",
        body: { type: "table", head: ["Website", "Type", "Share of links", "Answers"], rows: t.rows.map((r) => [r.key, typeName(r.type), percent(r.share, 1), number(r.answers)]) },
      };
    },
  },
  source_types: {
    name: "Kinds of source",
    help: "Your site, competitors, press, forums and so on",
    load: async (ctx, f) => {
      const rows = await sourceTypes(ctx, f);
      if (!rows.length) return none("source_types", "Kinds of source", "No links in these answers yet.");
      return {
        key: "source_types",
        title: "Kinds of source",
        evidence: "Observed",
        body: { type: "table", head: ["Kind", "Links", "Share"], rows: rows.map((r) => [typeName(r.type), number(r.n), percent(r.share)]) },
      };
    },
  },
  gaps: {
    name: "Pages that name rivals but not you",
    help: "Where to try to be included",
    load: async (ctx, f) => {
      const rows = await citationGap(ctx, f, 8);
      if (!rows.length) return none("gaps", "Pages that name rivals but not you", "None found in these dates.");
      return {
        key: "gaps",
        title: "Pages that name rivals but not you",
        evidence: "Observed",
        wide: true,
        body: { type: "table", head: ["Page", "Competitors named", "Answers"], rows: rows.map((r) => [clip(r.title || r.url, 90), r.rivals.slice(0, 3).join(", "), number(r.answers)]) },
      };
    },
  },
  revenue: {
    name: "Money from AI",
    help: "AI revenue, its share of the total, and what customers told you",
    money: true,
    load: async (ctx, f) => {
      const o = await overview(ctx, f);
      const h = headline(o);
      const items: Item[] = [];
      if (h) {
        items.push({ label: "AI revenue", value: money(h.observed, h.currency), evidence: "Observed", detail: `Of ${money(h.total, h.currency)} in total` });
        items.push({ label: "AI revenue share", value: percent(h.share, 1), evidence: "Observed" });
      }
      if (o.orders.asked) items.push({ label: "Customers who said AI", value: money(o.orders.declared.value, o.currency), evidence: "Declared", detail: plural(o.orders.declared.n, "order") });
      if (o.leads.total.n) items.push({ label: "AI leads", value: number(o.leads.observed.n), evidence: "Observed", detail: `Of ${number(o.leads.total.n)}` });
      if (o.site) items.push({ label: "Visits from AI", value: number(o.site.ai.sessions), evidence: "Observed" });
      if (!items.length) return null;
      return {
        key: "revenue",
        title: "Money from AI",
        note: "Observed is the least AI brought in, because some AI apps hide where visitors came from. It is never added to what customers told you.",
        wide: true,
        body: { type: "stats", items: items.slice(0, 4) },
      };
    },
  },
  revenue_engines: {
    name: "Money by AI assistant",
    help: "Which assistants bring sales",
    money: true,
    load: async (ctx, f) => {
      const [o, rows] = await Promise.all([overview(ctx, f), cut(ctx, f, "engine")]);
      if (!rows.length) return null;
      return {
        key: "revenue_engines",
        title: "Money by AI assistant",
        body: {
          type: "table",
          head: ["Assistant", "Orders seen", "Revenue seen (Observed)", "Customers told us (Declared)"],
          rows: rows.map((r) => [r.key === "other_ai" ? "Other AI" : engineName(r.key), number(r.observed.n), money(r.observed.value, o.currency), money(r.declared.value, o.currency)]),
        },
      };
    },
  },
  news: {
    name: "What changed",
    help: "Only moves bigger than normal variation",
    load: async (ctx, f) => {
      const rows = await whatChanged(ctx, f);
      if (!rows.length) return none("news", "What changed", "Nothing moved more than normal variation.");
      return { key: "news", title: "What changed", wide: true, body: { type: "list", items: rows.map((n) => ({ label: n.label, tone: n.tone, text: n.text })) } };
    },
  },
  jobs: {
    name: "What to do next",
    help: "The top jobs from your action list",
    load: async (ctx) => {
      const rows = await recommendations(ctx, "open", 5);
      if (!rows.length) return none("jobs", "What to do next", "No open jobs.");
      return { key: "jobs", title: "What to do next", wide: true, body: { type: "list", ordered: true, items: rows.map((r) => ({ text: r.title, detail: r.why })) } };
    },
  },
  wrong: {
    name: "Wrong claims",
    help: "What AI says that does not match your fact sheet",
    load: async (ctx, f) => {
      const rows = (await corrections(ctx)).filter((c) => c.status !== "dismissed" && (c.last_seen >= f.from || c.status === "resolved"));
      if (!rows.length) return none("wrong", "Wrong claims", "None found.");
      return {
        key: "wrong",
        title: "Wrong claims",
        evidence: "Observed",
        body: {
          type: "table",
          head: ["About", "AI says", "The truth", "Status"],
          rows: rows.slice(0, 8).map((c) => [c.subject, c.wrong_claim, c.correct_value, c.status === "resolved" ? "Fixed" : "Open"]),
        },
      };
    },
  },
  text: {
    name: "Your own words",
    help: "A heading and a few sentences",
    load: async (_, __, w) => (w.text?.trim() ? { key: "text", title: w.title?.trim() || "Notes", wide: true, body: { type: "text", text: w.text.trim() } } : null),
  },
} satisfies Record<string, Def>;
export type WidgetKey = keyof typeof DEFS;
export const WIDGETS = DEFS as Record<WidgetKey, Def>;
export const isWidget = (k: string): k is WidgetKey => Object.hasOwn(DEFS, k);

/** Loads blocks in order. A block that fails is replaced by a plain message, so one problem never loses a whole report. */
export async function loadBlocks(ctx: Ctx, f: Filter, widgets: Widget[], o: { money: boolean; moneyCtx?: Ctx }): Promise<Block[]> {
  const out = await Promise.all(
    widgets
      .filter((w) => isWidget(w.key) && (o.money || !WIDGETS[w.key].money))
      .map(async (w) => {
        const d = WIDGETS[w.key];
        const b = await d.load(d.money ? (o.moneyCtx ?? ctx) : ctx, f, w);
        return b && w.title?.trim() ? { ...b, title: w.title.trim().slice(0, 120) } : b;
      }),
  );
  return out.filter((b) => b !== null);
}
