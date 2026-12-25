/** Markdown to readable text. Link addresses and source chips go, so a web address can never count as a mention. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/\r/g, "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "")
    .replace(/\(\s*(\[[^\]]*\]\([^)\s]*(?:\s+"[^"]*")?\)[\s,;·]*)+\)/g, "") // ([source](https://…))
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\^?\d+\](?:\([^)]*\))?/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/[^\s)]+/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^[ \t]*[-*+][ \t]+/gm, "• ")
    .replace(/^[ \t]*\|?[ \t:|-]*-{3}[ \t:|-]*$\n?/gm, "")
    .replace(/[ \t]*\|[ \t]*/g, " | ")
    .replace(/^ \| | \| $/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|\W)[*_]([^*_\n]+)[*_](?=\W|$)/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/ ([.,;:!?])/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
/** Lower case, accents removed, same length per character where possible, so an index here is an index in the original. */
export const fold = (s: string): string =>
  Array.from(s)
    .map((c) => {
      const f = c
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[’‘`]/g, "'")
        .replace(/[‐-–—]/g, "-");
      return f.length === c.length ? f : c.toLowerCase().length === c.length ? c.toLowerCase() : c;
    })
    .join("");

export type Span = { start: number; end: number };
/** The sentence, list item or table row around an index, trimmed to a readable length. */
export function sentenceAt(text: string, index: number, max = 280): string {
  const before = text.slice(0, index);
  const line = before.lastIndexOf("\n") + 1;
  let start = line;
  for (const m of before.slice(line).matchAll(/[.!?]["')\]]?\s+(?=[\p{Lu}\d"'(])/gu)) {
    if (/(?:^|\s)(?:\d+|e\.g|i\.e|vs|co|ltd|st|mr|mrs|dr|no)\.?$/i.test(before.slice(line, line + m.index + 1).replace(/\.$/, ""))) continue;
    start = line + m.index + m[0].length;
  }
  const rest = text.slice(index);
  const nl = rest.indexOf("\n");
  const stop = rest.match(/[.!?]["')\]]?(?=\s+[\p{Lu}\d"'(]|\s*$|\n)/u);
  let end = index + (nl < 0 ? rest.length : nl);
  if (stop?.index !== undefined) end = Math.min(end, index + stop.index + stop[0].length);
  const s = text
    .slice(start, end)
    .replace(/^(?:[•\s]+|\d{1,2}[.)]\s+)+/, "")
    .trim();
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}
const squash = (s: string) =>
  fold(s)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
/** True when a quote really is in the text. Punctuation and spacing may differ. */
export const isQuoted = (quote: string, text: string): boolean => {
  const q = squash(quote.replace(/…$/, ""));
  return q.length >= 3 && squash(text).includes(q);
};
export const words = (s: string): string[] => squash(s).split(" ").filter(Boolean);
export const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

export type DiffPart = { kind: "same" | "added" | "removed"; text: string };
/** A line-by-line, then word-by-word, difference between two answers. */
export function diffText(before: string, after: string): DiffPart[] {
  const a = before.split(/(\s+)/),
    b = after.split(/(\s+)/);
  if (a.length * b.length > 4_000_000)
    return [
      { kind: "removed", text: before },
      { kind: "added", text: after },
    ];
  const w = b.length + 1;
  const t = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const out: DiffPart[] = [];
  const add = (kind: DiffPart["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last?.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      add("same", a[i++]);
      j++;
    } else if (j >= b.length || (i < a.length && t[(i + 1) * w + j] >= t[i * w + j + 1])) add("removed", a[i++]);
    else add("added", b[j++]);
  }
  return out;
}
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", pound: "£" };
/** Short labels from a shop, such as product names. Pages go through `readPage` instead. */
export const stripHtml = (s: string): string =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:#(\d+)|(\w+));/g, (m, n, w) => (n ? String.fromCodePoint(Math.min(Number(n), 0x10ffff)) : (ENTITIES[w] ?? m)))
    .replace(/\s+/g, " ")
    .trim();
