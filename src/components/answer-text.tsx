import type { Mention, TrackedBrand } from "@/lib/extract";
import type { DiffPart } from "@/lib/text";

/** Marks each brand in the plain text. The text is never treated as HTML. */
export function Highlighted({ text, mentions, brands }: { text: string; mentions: Mention[]; brands: TrackedBrand[] }) {
  const spans = mentions.flatMap((m) => m.spans.map((s) => ({ ...s, brand: brands.find((b) => b.id === m.brandId) }))).sort((a, b) => a.start - b.start);
  const out = [];
  let at = 0;
  for (const [i, s] of spans.entries()) {
    if (s.start < at) continue;
    out.push(text.slice(at, s.start));
    const own = s.brand?.kind !== "competitor";
    out.push(
      <mark
        key={i}
        title={own ? `${s.brand?.name}: yours` : `${s.brand?.name}: competitor`}
        className={own ? "rounded-sm bg-beam-soft px-0.5 font-semibold text-beam underline decoration-2" : "rounded-sm bg-sunk px-0.5 font-medium text-text underline decoration-dotted"}
      >
        {text.slice(s.start, s.end)}
      </mark>,
    );
    at = s.end;
  }
  out.push(text.slice(at));
  return <div className="whitespace-pre-wrap leading-relaxed">{out}</div>;
}
export function Diff({ parts }: { parts: DiffPart[] }) {
  return (
    <div className="whitespace-pre-wrap leading-relaxed">
      {parts.map((p, i) =>
        p.kind === "same" ? (
          <span key={i} className="text-muted">
            {p.text}
          </span>
        ) : p.kind === "added" ? (
          <ins key={i} className="bg-good-soft text-good">
            {p.text}
          </ins>
        ) : (
          <del key={i} className="bg-bad-soft text-bad">
            {p.text}
          </del>
        ),
      )}
    </div>
  );
}
