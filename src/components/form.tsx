"use client";
import { type ReactNode, useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button, buttonClass, cx, Notice, type Variant } from "./ui";

export type FormState = { ok?: string; error?: string; secret?: string; html?: string; data?: any } | null;
export type FormAction = (state: FormState, data: FormData) => Promise<FormState>;

/** Works without JavaScript. With it, results appear in place and are announced to screen readers. */
export function ActionForm({
  action,
  children,
  className,
  resetOnOk = false,
  render,
}: {
  action: FormAction;
  children: ReactNode;
  className?: string;
  resetOnOk?: boolean;
  render?: (state: FormState) => ReactNode;
}) {
  const [state, run] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnOk) ref.current?.reset();
  }, [state, resetOnOk]);
  return (
    <form ref={ref} action={run} className={className}>
      {children}
      <div aria-live="polite" className={state ? "mt-3" : ""}>
        {state?.error && <Notice tone="bad">{state.error}</Notice>}
        {state?.ok && <Notice tone="good">{state.ok}</Notice>}
        {state?.secret && <Secret value={state.secret} />}
        {state && render?.(state)}
      </div>
    </form>
  );
}
export function Submit({
  children,
  pending = "Working…",
  variant,
  small,
  confirm,
  name,
  value,
  className,
}: {
  children: ReactNode;
  pending?: string;
  variant?: Variant;
  small?: boolean;
  confirm?: string;
  name?: string;
  value?: string;
  className?: string;
}) {
  const s = useFormStatus();
  return (
    <Button variant={variant} small={small} className={className} disabled={s.pending} name={name} value={value} onClick={confirm ? (e) => !window.confirm(confirm) && e.preventDefault() : undefined}>
      {s.pending ? pending : children}
    </Button>
  );
}
export function Secret({ value }: { value: string }) {
  return (
    <div className="mt-3 rounded-control border border-line bg-sunk p-3">
      <p className="text-sm">Copy this now. We only show it once.</p>
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all font-mono text-sm">{value}</code>
        <Copy text={value} />
      </div>
    </div>
  );
}
export function Copy({ text, label = "Copy", small = true }: { text: string; label?: string; small?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={buttonClass("secondary", small)}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 2000);
      }}
    >
      <span aria-live="polite">{done ? "Copied" : label}</span>
    </button>
  );
}
/** Submits its form when a choice changes, with a plain button for people without JavaScript. */
export function AutoSelect({ name, value, options, label, className }: { name: string; value: string; options: { value: string; label: string }[]; label: string; className?: string }) {
  return (
    <label className={cx("flex items-center gap-2 text-sm", className)}>
      <span className="text-muted">{label}</span>
      <select name={name} defaultValue={value} className="field w-auto py-1" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit">Go</button>
      </noscript>
    </label>
  );
}
/** Reloads the page while background work is running. */
export function Refresh({ seconds = 4 }: { seconds?: number }) {
  useEffect(() => {
    const t = setTimeout(() => window.location.reload(), seconds * 1000);
    return () => clearTimeout(t);
  }, [seconds]);
  return null;
}
