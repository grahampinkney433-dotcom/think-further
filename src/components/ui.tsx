import Link from "next/link";
import { type ComponentProps, type ReactNode, useId } from "react";
import { GLOSSARY, type TermKey } from "@/lib/glossary";
import { TabRow } from "./tab-row";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------- actions ----------
const BUTTON = "inline-flex items-center justify-center gap-2 rounded-control border px-4 py-2 font-medium no-underline transition-colors disabled:opacity-60";
const VARIANTS = {
  primary: "border-transparent bg-action text-on-action hover:bg-action-hover",
  volt: "border-transparent bg-volt font-semibold text-ink hover:bg-volt-deep",
  secondary: "border-control bg-card text-text hover:bg-sunk",
  quiet: "border-transparent bg-transparent text-link hover:underline px-2",
  danger: "border-bad bg-card text-bad hover:bg-bad-soft",
};
export type Variant = keyof typeof VARIANTS;
export const buttonClass = (variant: Variant = "primary", small = false) => cx(BUTTON, VARIANTS[variant], small ? "min-h-8 px-3 py-1 text-sm whitespace-nowrap" : "min-h-10");
export function Button({ variant = "primary", small, className, type = "submit", ...props }: ComponentProps<"button"> & { variant?: Variant; small?: boolean }) {
  return <button type={type} className={cx(buttonClass(variant, small), className)} {...props} />;
}
export function ButtonLink({ variant = "primary", small, className, ...props }: ComponentProps<typeof Link> & { variant?: Variant; small?: boolean }) {
  return <Link className={cx(buttonClass(variant, small), className)} {...props} />;
}
export const Arrow = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 12h15M14 6l6 6-6 6" />
  </svg>
);
export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link className={cx("text-link underline decoration-1 hover:decoration-2", className)} {...props} />;
}

// ---------- layout ----------
export function PageHeader({ title, intro, eyebrow, children }: { title: ReactNode; intro?: ReactNode; eyebrow?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        {eyebrow && <p className="eyebrow mb-2 text-beam">{eyebrow}</p>}
        <h1 className="text-3xl">{title}</h1>
        {intro && <p className="mt-2 text-muted">{intro}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
export function Card({ title, note, action, children, className, id }: { title?: ReactNode; note?: ReactNode; action?: ReactNode; children?: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cx("min-w-0 rounded-card border border-line bg-card p-5 shadow-card", className)}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-lg">{title}</h2>}
            {note && <p className="mt-1 text-sm text-muted">{note}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export const Grid = ({ cols = 2, children, className }: { cols?: 2 | 3 | 4; children: ReactNode; className?: string }) => (
  <div className={cx("grid grid-cols-1 gap-4", { 2: "lg:grid-cols-2", 3: "sm:grid-cols-2 xl:grid-cols-3", 4: "sm:grid-cols-2 xl:grid-cols-4" }[cols], className)}>{children}</div>
);
export const Stack = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx("space-y-4", className)}>{children}</div>;

// ---------- labels ----------
export function Term({ k, children }: { k: TermKey; children?: ReactNode }) {
  const g = GLOSSARY[k];
  const id = useId();
  return (
    <span className="group relative inline-block">
      <button type="button" className="cursor-help border-b border-dotted border-control text-left" aria-describedby={id}>
        {children ?? g.term}
      </button>
      <span
        id={id}
        role="tooltip"
        className="absolute left-0 top-full z-30 mt-1 hidden w-64 max-w-[70vw] rounded-control bg-ink p-3 text-left font-sans text-sm font-normal normal-case tracking-normal text-paper shadow-card ring-1 ring-control group-focus-within:block group-hover:block"
      >
        {g.short}
        {g.formula && <span className="mt-1 block text-mist">{g.formula}</span>}
      </span>
    </span>
  );
}
export type Evidence = "Observed" | "Declared" | "Estimated";
export function EvidenceTag({ kind }: { kind: Evidence }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-line px-2 py-0.5 text-xs font-medium text-muted">
      <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" className="text-beam">
        <circle cx="5" cy="5" r="4" fill={kind === "Observed" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" />
        {kind === "Declared" && <path d="M5 1a4 4 0 0 0 0 8z" fill="currentColor" />}
      </svg>
      <span className="[&_[role=tooltip]]:left-auto [&_[role=tooltip]]:right-0">
        <Term k={kind.toLowerCase() as TermKey}>{kind}</Term>
      </span>
    </span>
  );
}
export type Tone = "neutral" | "good" | "warn" | "bad" | "beam";
const TONES: Record<Tone, string> = { neutral: "bg-sunk text-muted", good: "bg-good-soft text-good", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", beam: "bg-beam-soft text-beam" };
const TONE_ICON: Record<Tone, string> = { neutral: "", good: "✓ ", warn: "! ", bad: "✕ ", beam: "" };
export const Badge = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) => (
  <span className={cx("inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", TONES[tone])}>
    {TONE_ICON[tone] && <span aria-hidden="true">{TONE_ICON[tone]}</span>}
    {children}
  </span>
);
export function Notice({ tone = "neutral", title, children }: { tone?: Tone; title?: string; children?: ReactNode }) {
  return (
    <div
      role={tone === "bad" ? "alert" : "note"}
      className={cx("rounded-control border-l-4 p-4", TONES[tone], { neutral: "border-control", good: "border-good", warn: "border-warn", bad: "border-bad", beam: "border-beam" }[tone])}
    >
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={title ? "mt-1" : ""}>{children}</div>}
    </div>
  );
}
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-control p-8 text-center">
      <h2 className="text-lg">{title}</h2>
      {children && <div className="mx-auto mt-2 max-w-md text-muted">{children}</div>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  );
}
export const Updated = ({ at }: { at: string | null }) => <p className="text-sm text-muted">{at ? `Last updated ${at}` : "Not updated yet"}</p>;

// ---------- numbers ----------
export type StatProps = {
  label: ReactNode;
  value: ReactNode;
  evidence?: Evidence;
  detail?: ReactNode;
  trend?: { direction: "up" | "down" | "flat"; text: string; good?: boolean } | null;
  href?: string;
  hero?: boolean;
};
export function Stat({ label, value, evidence, detail, trend, href, hero }: StatProps) {
  return (
    <div className="flex min-w-0 flex-col rounded-card border border-line bg-card p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-2 text-sm font-medium text-muted">
        <span>{label}</span>
        {evidence && <EvidenceTag kind={evidence} />}
      </div>
      <p className={cx("mt-2 font-display font-semibold tracking-tight", hero ? "text-5xl text-beam" : "text-3xl")}>{value}</p>
      {trend && (
        <p className={cx("mt-1 text-sm font-medium", trend.direction === "flat" ? "text-muted" : trend.good === false ? "text-bad" : "text-good")}>
          <span aria-hidden="true">{{ up: "▲ ", down: "▼ ", flat: "" }[trend.direction]}</span>
          {trend.text}
        </p>
      )}
      {detail && <div className="mt-1 text-sm text-muted">{detail}</div>}
      {href && (
        <Link href={href} className="mt-auto pt-3 text-sm text-link underline">
          See the answers behind this
        </Link>
      )}
    </div>
  );
}
export function Meter({ value, max = 1, label, tone = "beam" }: { value: number; max?: number; label: string; tone?: "beam" | "warn" | "bad" | "neutral" }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} className="h-2 w-full overflow-hidden rounded-full bg-sunk">
      <div className={cx("h-full rounded-full", { beam: "bg-beam", warn: "bg-warn", bad: "bg-bad", neutral: "bg-control" }[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}

// ---------- tables ----------
export function Table({ caption, head, children, hideCaption = true }: { caption: string; head: ReactNode[]; children: ReactNode; hideCaption?: boolean }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
    <section className="relative -mx-1 overflow-x-auto px-1" tabIndex={0} aria-label={caption}>
      <table className="w-full border-collapse text-left">
        <caption className={hideCaption ? "sr-only" : "mb-2 text-left text-sm text-muted"}>{caption}</caption>
        <thead>
          <tr className="border-b border-line">
            {head.map((h, i) => (
              <th key={i} scope="col" className="whitespace-nowrap px-2 py-2 text-sm font-medium text-muted">
                {h || <span className="sr-only">Actions</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr]:border-line [&>tr:last-child]:border-0">{children}</tbody>
      </table>
    </section>
  );
}
export const Td = ({ className, ...p }: ComponentProps<"td">) => <td className={cx("px-2 py-2.5 align-top", className)} {...p} />;

// ---------- forms ----------
export function Field({ label, hint, name, children, className }: { label: ReactNode; hint?: ReactNode; name: string; children?: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label htmlFor={name} className="mb-1 block font-medium">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${name}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
export const Input = ({ name, className, ...p }: ComponentProps<"input"> & { name: string }) => <input id={name} name={name} className={cx("field", className)} {...p} />;
export const Textarea = ({ name, className, ...p }: ComponentProps<"textarea"> & { name: string }) => <textarea id={name} name={name} className={cx("field", className)} {...p} />;
export function Select({ name, options, className, ...p }: ComponentProps<"select"> & { name: string; options: { value: string; label: string }[] | string[] }) {
  return (
    <select id={name} name={name} className={cx("field", className)} {...p}>
      {options.map((o) => {
        const v = typeof o === "string" ? { value: o, label: o } : o;
        return (
          <option key={v.value} value={v.value}>
            {v.label}
          </option>
        );
      })}
    </select>
  );
}
export function Check({ name, label, value = "1", ...p }: ComponentProps<"input"> & { name: string; label: ReactNode }) {
  return (
    <label className="flex min-h-8 items-start gap-2">
      <input type="checkbox" name={name} value={value} className="mt-1 size-4 shrink-0 accent-action" {...p} />
      <span>{label}</span>
    </label>
  );
}
export function Tabs({ items, current, label }: { items: { href: string; label: string; key: string }[]; current: string; label: string }) {
  return (
    <TabRow label={label} current={current}>
      {items.map((i) => (
        <Link
          key={i.key}
          href={i.href}
          aria-current={i.key === current ? "page" : undefined}
          className={cx("-mb-px whitespace-nowrap border-b-2 px-3 py-2 font-medium", i.key === current ? "border-link text-link" : "border-transparent text-muted hover:text-text")}
        >
          {i.label}
        </Link>
      ))}
    </TabRow>
  );
}
export function More({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  return (
    <details className="group mt-3">
      <summary className="inline-flex items-center gap-1 text-sm font-medium text-link">
        <span aria-hidden="true" className="transition-transform group-open:rotate-90">
          ›
        </span>
        {summary}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}
