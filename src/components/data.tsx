import type { ReactNode } from "react";
import { engine, engineName, location } from "@/lib/config";
import { number, percent, shortDate } from "@/lib/format";
import type { TermKey } from "@/lib/glossary";
import { type Metrics, type Rate, trend } from "@/lib/metrics";
import type { Filter } from "@/services/measure";
import { AutoSelect } from "./form";
import { Badge, Button, cx, type Evidence, EvidenceTag, Stat, Term, type Tone } from "./ui";

export type Query = Record<string, string | undefined | null>;
/** Builds a link that keeps the current filters. */
export const link = (path: string, ...parts: Query[]): string => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(Object.assign({}, ...parts) as Query)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
};
export const queryOf = (f: Filter & { range?: string }): Query => ({
  ...(f.range === "custom" ? { from: f.from, to: f.to } : { range: f.range }),
  engine: f.engine,
  topic: f.topic,
  tag: f.tag,
  country: f.country,
  branded: f.branded,
  segment: f.segment,
  persona: f.persona,
  compare: f.compare,
});

export function Filters({
  filter,
  engines,
  facets,
  keep = {},
  extra,
}: {
  filter: Filter & { range: string };
  engines: string[];
  facets?: { topics: string[]; countries: string[]; tags: string[] };
  keep?: Query;
  extra?: ReactNode;
}) {
  const any = (label: string) => ({ value: "", label });
  const carried = { ...keep, compare: filter.compare, engine: filter.engine, topic: filter.topic, tag: filter.tag, country: filter.country, branded: filter.branded };
  return (
    <div className="no-print mb-5 flex flex-wrap items-end gap-2">
      <form method="get" className="flex flex-wrap items-end gap-2">
        {Object.entries(keep).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
        <AutoSelect
          name="range"
          label="Dates"
          value={filter.range === "custom" ? "" : filter.range}
          options={[
            ...(filter.range === "custom" ? [any(`${shortDate(filter.from)} to ${shortDate(filter.to)}`)] : []),
            { value: "7", label: "Last 7 days" },
            { value: "28", label: "Last 28 days" },
            { value: "90", label: "Last 90 days" },
            { value: "365", label: "Last 12 months" },
          ]}
        />
        <AutoSelect name="compare" label="Compared with" value={filter.compare ?? ""} options={[any("The period before"), { value: "year", label: "A year earlier" }]} />
        {engines.length > 0 && <AutoSelect name="engine" label="Engine" value={filter.engine ?? ""} options={[any("All engines"), ...engines.map((e) => ({ value: e, label: engineName(e) }))]} />}
        {facets && facets.topics.length > 1 && (
          <AutoSelect name="topic" label="Topic" value={filter.topic ?? ""} options={[any("All topics"), ...facets.topics.map((t) => ({ value: t, label: t }))]} />
        )}
        {facets && facets.tags.length > 0 && <AutoSelect name="tag" label="Tag" value={filter.tag ?? ""} options={[any("All tags"), ...facets.tags.map((t) => ({ value: t, label: t }))]} />}
        {facets && facets.countries.length > 1 && (
          <AutoSelect name="country" label="Country" value={filter.country ?? ""} options={[any("All countries"), ...facets.countries.map((c) => ({ value: c, label: location(c).name }))]} />
        )}
        {(facets || filter.branded) && (
          <AutoSelect
            name="branded"
            label="Prompt type"
            value={filter.branded ?? ""}
            options={[any("All prompts"), { value: "no", label: "Without your name" }, { value: "yes", label: "With your name" }]}
          />
        )}
        {extra}
      </form>
      <details className="relative" open={filter.range === "custom" || undefined}>
        <summary className="flex min-h-10 items-center text-sm font-medium text-link">Pick dates</summary>
        <form method="get" className="mt-2 flex flex-wrap items-end gap-2">
          {Object.entries(carried).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
          <label className="text-sm text-muted">
            From
            <input type="date" name="from" required defaultValue={filter.from} className="field block" />
          </label>
          <label className="text-sm text-muted">
            To
            <input type="date" name="to" required defaultValue={filter.to} className="field block" />
          </label>
          <Button small variant="secondary">
            Show
          </Button>
        </form>
      </details>
    </div>
  );
}

export const range = (r: Rate): string => (r.value === null ? "Not enough answers yet" : `${number(r.k)} of ${number(r.n)} answers. Likely between ${percent(r.low)} and ${percent(r.high)}.`);
/** A rate with its sample size, interval and an arrow only when the change is clear. */
export function RateStat({
  term,
  label,
  now,
  before,
  href,
  hero,
  good = true,
  evidence = "Observed",
  since = "the period before",
}: {
  term: TermKey;
  label: string;
  now: Rate;
  before?: Rate | null;
  href?: string;
  hero?: boolean;
  good?: boolean;
  evidence?: Evidence;
  since?: string;
}) {
  const t = before ? trend(now, before) : null;
  return (
    <Stat
      label={<Term k={term}>{label}</Term>}
      value={percent(now.value)}
      evidence={evidence}
      hero={hero}
      href={now.value === null ? undefined : href}
      detail={range(now)}
      trend={
        t && {
          direction: t.certain ? t.direction : "flat",
          text: t.certain ? `${Math.abs(Math.round(t.change * 100))} points ${t.direction} on ${since}` : `No clear change on ${since}`,
          good: t.direction === "up" ? good : !good,
        }
      }
    />
  );
}
export function RateCell({ r, bold }: { r: Rate | null | undefined; bold?: boolean }) {
  if (!r || r.value === null) return <span className="text-muted">No data</span>;
  return (
    <span className={cx("whitespace-nowrap", bold && "font-semibold")} title={range(r)}>
      {percent(r.value)}
      <span className="block text-sm font-normal text-muted">
        {percent(r.low)} to {percent(r.high)}
      </span>
    </span>
  );
}
export const sentimentWord = (s: number | null | undefined): { text: string; tone: Tone } =>
  s === null || s === undefined
    ? { text: "Not analysed", tone: "neutral" }
    : s > 0.25
      ? { text: "Positive", tone: "good" }
      : s < -0.25
        ? { text: "Negative", tone: "bad" }
        : { text: "Neutral", tone: "neutral" };
export const Sentiment = ({ value }: { value: number | null | undefined }) => {
  const w = sentimentWord(value);
  return (
    <Badge tone={w.tone}>
      {w.text}
      {typeof value === "number" ? ` ${value > 0 ? "+" : ""}${value.toFixed(1)}` : ""}
    </Badge>
  );
};
export const EngineLabel = ({ id }: { id: string }) => <span title={`Collected through the ${engine(id).surface ?? "public"} surface`}>{engineName(id)}</span>;
export const FailureNote = ({ m }: { m: Metrics }) => (
  <p className="text-sm text-muted">
    <EvidenceTag kind="Observed" /> Based on {number(m.validAnswers)} answers{m.noAnswer > 0 && `, plus ${number(m.noAnswer)} searches where no AI answer appeared`}.{" "}
    {m.failureRate.k ? `${percent(m.failureRate.value, 1)} of checks failed and are left out.` : "No checks failed."}
  </p>
);
const PART_NAMES = {
  mention: "Named in the answer",
  citation: "Linked to as a source",
  position: "How early you are named",
  sentiment: "How you are described",
  recommendation: "Actively recommended",
} as const;
export function ScoreParts({ m }: { m: Metrics }) {
  return (
    <ul className="space-y-1.5 text-sm">
      {m.scoreParts.map((p) => (
        <li key={p.key} className="flex justify-between gap-4">
          <span>
            {PART_NAMES[p.key]} <span className="text-muted">(weight {p.weight})</span>
          </span>
          <span className="font-medium">{p.value === null ? "Left out: no data" : `${Math.round(p.value * 100)} of 100`}</span>
        </li>
      ))}
    </ul>
  );
}
