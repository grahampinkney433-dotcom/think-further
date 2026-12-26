"use client";
import { useEffect, useId, useRef, useState } from "react";
import { More } from "./ui";

export type Series = { name: string; own?: boolean; points: { day: string; value: number | null; low?: number; high?: number }[] };
type Format = "percent" | "number" | "score" | "money";
const STROKES = ["stroke-series-2", "stroke-series-3", "stroke-series-4", "stroke-series-5"];
const FILLS = ["fill-series-2", "fill-series-3", "fill-series-4", "fill-series-5"];
const BGS = ["bg-series-2", "bg-series-3", "bg-series-4", "bg-series-5"];
const DASH = ["", "6 3", "2 3", "8 3 2 3"];
const show = (v: number | null | undefined, f: Format, currency = "GBP") =>
  v === null || v === undefined
    ? "No data"
    : f === "percent"
      ? `${(v * 100).toFixed(0)}%`
      : f === "money"
        ? v.toLocaleString("en-GB", { style: "currency", currency, maximumFractionDigits: 0 })
        : v.toLocaleString("en-GB", { maximumFractionDigits: f === "score" ? 0 : 1 });
const short = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
function niceMax(v: number, f: Format) {
  if (f === "percent") return v > 0.6 ? 1 : v > 0.3 ? 0.6 : 0.3;
  if (f === "score") return 100;
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v) ?? v;
}

/** Own brand is always Beam and thicker. Competitors get neutrals and indigo tints, a dash pattern and a direct label, so colour is never the only cue. */
export function LineChart({
  title,
  series,
  format = "percent",
  notes = [],
  currency,
  height = 260,
}: {
  title: string;
  series: Series[];
  format?: Format;
  notes?: { day: string; text: string }[];
  currency?: string;
  height?: number;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  // Drawn at the size it is shown, so text stays readable on a phone. Narrow charts rely on the legend instead of end labels.
  const [W, setW] = useState(760);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const watch = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const days = [...new Set(series.flatMap((s) => s.points.map((p) => p.day)))].sort();
  const ordered = [...series].sort((a, b) => Number(b.own ?? false) - Number(a.own ?? false));
  const look = (s: Series) =>
    s.own
      ? { stroke: "stroke-series-1", fill: "fill-series-1", bg: "bg-series-1", dash: "" }
      : (() => {
          const i = ordered.filter((x) => !x.own).indexOf(s) % 4;
          return { stroke: STROKES[i], fill: FILLS[i], bg: BGS[i], dash: DASH[i] };
        })();
  const wide = W >= 560;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.points.map((p) => p.high ?? p.value ?? 0))), format);
  const H = height,
    L = format === "money" ? 60 : max >= 10_000 ? 54 : 44,
    R = wide ? 150 : 14,
    T = 12,
    B = 28;
  const x = (i: number) => L + (days.length < 2 ? (W - L - R) / 2 : (i / (days.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  if (!days.length) return <p className="text-muted">No data for these dates yet.</p>;

  const lines = ordered.map((s) => {
    const by = new Map(s.points.map((p) => [p.day, p]));
    const segments: string[] = [];
    let run: string[] = [];
    days.forEach((d, i) => {
      const v = by.get(d)?.value;
      if (v === null || v === undefined) {
        if (run.length) segments.push(run.join(" "));
        run = [];
      } else run.push(`${run.length ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
    });
    if (run.length) segments.push(run.join(" "));
    const lastI = days.findLastIndex((d) => typeof by.get(d)?.value === "number");
    const band = s.own ? days.map((d, i) => ({ i, p: by.get(d) })).filter((q) => q.p?.low !== undefined && q.p.high !== undefined) : [];
    return { s, by, d: segments.join(" "), lastI, lastV: lastI >= 0 ? (by.get(days[lastI])?.value as number) : null, band, ...look(s) };
  });
  // Push end labels apart so they never overlap.
  const labels = lines
    .filter((l) => l.lastV !== null)
    .map((l) => ({ l, y: y(l.lastV as number) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 15) labels[i].y = labels[i - 1].y + 15;
  const over = labels.length ? labels[labels.length - 1].y - (H - B) : 0;
  if (over > 0) for (const q of labels) q.y -= over;
  const step = Math.max(1, Math.ceil(days.length / (wide ? 6 : 3)));

  return (
    <figure>
      <figcaption id={`${id}-t`} className="sr-only">
        {title}
      </figcaption>
      <div ref={box} className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block h-auto w-full"
          role="img"
          aria-labelledby={`${id}-t`}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * W;
            const i = Math.round(((px - L) / (W - L - R)) * (days.length - 1));
            setHover(i >= 0 && i < days.length ? i : null);
          }}
          onPointerLeave={() => setHover(null)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((g) => (
            <g key={g}>
              <line x1={L} x2={W - R} y1={y(g * max)} y2={y(g * max)} className="stroke-line" strokeWidth="1" />
              <text x={L - 8} y={y(g * max) + 4} textAnchor="end" className="fill-muted text-[12px]">
                {show(g * max, format, currency)}
              </text>
            </g>
          ))}
          {days.map(
            (d, i) =>
              (i % step === 0 || i === days.length - 1) &&
              !(i !== days.length - 1 && days.length - 1 - i < step * 0.7) && (
                <text key={d} x={x(i)} y={H - 8} textAnchor="middle" className="fill-muted text-[12px]">
                  {short(d)}
                </text>
              ),
          )}
          {lines.map(
            (l) =>
              l.band.length > 1 && (
                <path
                  key={`${l.s.name}-b`}
                  className="fill-series-1"
                  opacity="0.12"
                  d={`M${l.band.map((q) => `${x(q.i)} ${y(q.p?.high as number)}`).join("L")}L${[...l.band]
                    .reverse()
                    .map((q) => `${x(q.i)} ${y(q.p?.low as number)}`)
                    .join("L")}Z`}
                />
              ),
          )}
          {(wide ? notes : notes.map((n) => ({ ...n, text: "" })))
            .filter((n) => days.includes(n.day))
            .map((n, i) => {
              // Write towards the side with more room, and say so when the note does not fit.
              const at = x(days.indexOf(n.day));
              const left = at - L > W - R - at;
              const fits = Math.floor((left ? at - L : W - R - at) / 5.8);
              return (
                <g key={i}>
                  <line x1={x(days.indexOf(n.day))} x2={x(days.indexOf(n.day))} y1={T} y2={H - B} className="stroke-control" strokeWidth="1" strokeDasharray="3 3" />
                  <text x={left ? at - 4 : at + 4} textAnchor={left ? "end" : "start"} y={T + 10 + (i % 3) * 12} className="fill-muted text-[11px]">
                    {n.text.length > fits ? `${n.text.slice(0, Math.max(0, fits - 1)).trimEnd()}…` : n.text}
                  </text>
                </g>
              );
            })}
          {[...lines].reverse().map((l) => (
            <g key={l.s.name}>
              <path d={l.d} className={l.stroke} fill="none" strokeWidth={l.s.own ? 3.5 : 2} strokeDasharray={l.dash} strokeLinejoin="round" strokeLinecap="round" />
              {l.lastV !== null && <circle cx={x(l.lastI)} cy={y(l.lastV)} r={l.s.own ? 5 : 4} className={`${l.fill} stroke-card`} strokeWidth="2" />}
            </g>
          ))}
          {(wide ? labels : []).map(({ l, y: ly }) => (
            <text key={l.s.name} x={W - R + 12} y={ly + 4} className={`fill-text text-[12px] ${l.s.own ? "font-semibold" : ""}`}>
              {l.s.name.length > 20 ? `${l.s.name.slice(0, 19)}…` : l.s.name}
            </text>
          ))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="stroke-control" strokeWidth="1" />}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-40 rounded-control border border-line bg-card p-3 text-sm shadow-card"
            style={x(hover) > W / 2 ? { right: `${((W - x(hover)) / W) * 100 + 2}%` } : { left: `${(x(hover) / W) * 100 + 2}%` }}
          >
            <p className="mb-1 font-medium">{short(days[hover])}</p>
            {lines.map((l) => {
              const p = l.by.get(days[hover]);
              return (
                <p key={l.s.name} className="flex items-center gap-2">
                  <span aria-hidden="true" className={`h-0.5 w-3 ${l.bg}`} />
                  <span className="font-semibold">{show(p?.value, format, currency)}</span>
                  <span className="text-muted">{l.s.name}</span>
                </p>
              );
            })}
          </div>
        )}
      </div>
      {series.length > 1 && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {lines.map((l) => (
            <li key={l.s.name} className="flex items-center gap-2">
              <svg width="20" height="6" aria-hidden="true">
                <line x1="0" x2="20" y1="3" y2="3" className={l.stroke} strokeWidth={l.s.own ? 4 : 2} strokeDasharray={l.dash} />
              </svg>
              {l.s.name}
            </li>
          ))}
        </ul>
      )}
      <More summary="Show as a table">
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard */}
        <section className="max-h-72 overflow-auto" tabIndex={0} aria-label={`${title}, as a table`}>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="p-1">
                  Date
                </th>
                {ordered.map((s) => (
                  <th scope="col" key={s.name} className="p-1">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d} className="border-b border-line">
                  <th scope="row" className="p-1 font-normal">
                    {short(d)}
                  </th>
                  {lines.map((l) => (
                    <td key={l.s.name} className="p-1">
                      {show(l.by.get(d)?.value, format, currency)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </More>
    </figure>
  );
}

/** Horizontal bars with the value written beside each one. The labels are the table view. */
export function BarList({
  title,
  rows,
  format = "percent",
  currency,
}: {
  title: string;
  rows: { label: string; value: number | null; own?: boolean; detail?: string; low?: number; high?: number }[];
  format?: Format;
  currency?: string;
}) {
  const max = Math.max(...rows.map((r) => r.high ?? r.value ?? 0), 0.0001);
  return (
    <table className="w-full text-left">
      <caption className="sr-only">{title}</caption>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} title={`${r.label}: ${show(r.value, format, currency)}${r.detail ? `, ${r.detail}` : ""}`}>
            <th scope="row" className={`w-2/5 max-w-0 truncate py-1.5 pr-3 font-normal ${r.own ? "font-semibold" : ""}`}>
              {r.label}
            </th>
            <td className="w-full py-1.5">
              <div className="flex items-center gap-2">
                <div className="relative h-4 flex-1">
                  <div className={`h-4 rounded-r-[4px] ${r.own ? "bg-series-1" : "bg-series-3"}`} style={{ width: `${((r.value ?? 0) / max) * 100}%`, minWidth: r.value ? 2 : 0 }} />
                  {r.low !== undefined && r.high !== undefined && (
                    <div aria-hidden="true" className="absolute top-1/2 h-px bg-text" style={{ left: `${(r.low / max) * 100}%`, width: `${((r.high - r.low) / max) * 100}%` }} />
                  )}
                </div>
                <span className="min-w-28 shrink-0 text-sm whitespace-nowrap">
                  {show(r.value, format, currency)}
                  {r.detail && <span className="text-muted"> {r.detail}</span>}
                </span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
