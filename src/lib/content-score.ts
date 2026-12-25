/** Runs in the browser as people type, and on the server when a draft is saved. Keep it free of server imports. */
export type Term = { term: string; answers: number };
export type Question = { text: string; from: "prompt" | "search" | "customer" };
export type ScoreInput = { body: string; terms: Term[]; questions: Question[]; banned: string[] };
export type ScorePart = { key: string; label: string; points: number; out: number; tip: string };
export type ContentScore = { score: number; words: number; parts: ScorePart[]; terms: (Term & { used: boolean })[]; questions: (Question & { covered: boolean })[]; banned: string[]; todo: string[] };

const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}£€$%.]+/gu, " ")
    .replace(/\.(?=\s|$)/g, "")
    .trim();
const STOP = new Set(
  "a an and are as at be best but by can could do does for from get give good great has have how i in is it its me more most my of on or our should some that the their them there these they this to top uk us was we what when where which who why will with would you your not no than then also any all if so into about over up out very just one two per".split(
    " ",
  ),
);
const stem = (w: string) => (w.length > 4 ? w.replace(/(?:ies)$/, "y").replace(/(?:ing|ed|es|s)$/, "") : w.replace(/s$/, ""));
export const keyWords = (s: string): string[] => [
  ...new Set(
    fold(s)
      .split(" ")
      .filter((w) => w.length > 1 && !STOP.has(w))
      .map(stem),
  ),
];
/** What assistants say in almost any answer. It tells a writer nothing about the topic. */
const FILLER = new Set(
  "d ll ve re m s t before after here there check options option recommend recommended recommends consider good great best better people most look looking choose choosing find also well known offers offer worth popular need needs want wants depends keep note tip tips overall while because so change changes buy buying way ways things thing lot make makes made sure".split(
    " ",
  ),
);
/** Phrases that keep coming up in answers to the same questions. Counted by answer, not by how often one answer repeats itself. */
export function commonTerms(answers: string[], skip: string[], max = 25): Term[] {
  const hits = new Map<string, number>();
  const banned = new Set(skip.flatMap((s) => fold(s).split(" ")));
  for (const a of answers) {
    const seen = new Set<string>();
    for (const line of a.split(/[.!?:;\n|]+/)) {
      const w = fold(line).split(" ").filter(Boolean);
      for (let i = 0; i < w.length; i++)
        for (let n = 1; n <= 3 && i + n <= w.length; n++) {
          const part = w.slice(i, i + n);
          if ([part[0], part[n - 1]].some((x) => STOP.has(x) || FILLER.has(x)) || part.some((x) => banned.has(x) || /^[\d£€$%.]+/.test(x))) continue;
          if (n === 1 && part[0].length < 4) continue;
          seen.add(part.join(" "));
        }
    }
    for (const t of seen) hits.set(t, (hits.get(t) ?? 0) + 1);
  }
  const need = Math.max(2, Math.ceil(answers.length * 0.2));
  const list = [...hits].filter(([, n]) => n >= need).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
  const out: Term[] = [];
  for (const [term, n] of list) {
    // "monthly subscription" makes "monthly" pointless unless the shorter one is much more common.
    if (out.some((o) => (` ${o.term} `.includes(` ${term} `) && o.answers >= n * 0.7) || (` ${term} `.includes(` ${o.term} `) && o.answers <= n))) continue;
    out.push({ term, answers: n });
    if (out.length >= max) break;
  }
  return out;
}
const plain = (md: string) =>
  md
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>#|]/g, " ");
export function scoreContent(i: ScoreInput): ContentScore {
  const text = plain(i.body);
  const folded = ` ${fold(text)} `;
  const stems = ` ${folded.trim().split(" ").map(stem).join(" ")} `;
  const count = folded.trim() ? folded.trim().split(" ").length : 0;
  const sections: { heading: string; text: string }[] = [{ heading: "", text: "" }];
  for (const line of i.body.split("\n")) {
    const h = line.match(/^#{1,4}\s+(.+)/);
    if (h) sections.push({ heading: h[1], text: "" });
    else (sections.at(-1) as { text: string }).text += `${line}\n`;
  }
  const terms = i.terms.map((t) => ({ ...t, used: stems.includes(` ${t.term.split(" ").map(stem).join(" ")} `) }));
  const questions = i.questions.map((q) => {
    const want = keyWords(q.text);
    const covered = sections.some((s) => {
      const have = new Set(keyWords(`${s.heading} ${plain(s.text)}`));
      return plain(s.text).trim().split(/\s+/).length >= 12 && want.length > 0 && want.filter((w) => have.has(w)).length / want.length >= 0.7;
    });
    return { ...q, covered };
  });
  const banned = i.banned.filter((b) => b.trim() && folded.includes(` ${fold(b)} `));
  const h2 = sections.filter((s) => s.heading).length;
  const paragraphs = i.body.split(/\n\s*\n/).filter((p) => !/^\s*([#|>*-]|\d+\.)/.test(p) && p.trim());
  const long = paragraphs.filter((p) => plain(p).trim().split(/\s+/).length > 90).length;
  const first = paragraphs[0] ? plain(paragraphs[0]).trim().split(/\s+/).length : 0;
  const figures = (text.match(/(?:£|€|\$)\s?\d|\b\d+(?:[.,]\d+)?\s?(?:%|\p{L}{2,})/gu) ?? []).length;
  const links = (i.body.match(/\]\(https?:\/\//g) ?? []).length;
  const listed = /^\s*(?:[-*]|\d+\.)\s/m.test(i.body) || /^\|.+\|/m.test(i.body);
  const gaps = (i.body.match(/\[ADD:/g) ?? []).length;
  const share = (n: number, of: number) => (of ? n / of : 1);
  const used = terms.filter((t) => t.used).length,
    covered = questions.filter((q) => q.covered).length;
  const part = (key: string, label: string, got: number, out: number, tip: string): ScorePart => ({ key, label, points: count ? Math.round(got * out) : 0, out, tip: got >= 0.999 ? "" : tip });
  const parts = [
    part("questions", "Questions answered", share(covered, questions.length), 30, "Answer more of the questions people ask."),
    part("terms", "Topics covered", Math.min(1, share(used, terms.length) / 0.7), 25, "Cover more of the topics AI answers bring up."),
    part(
      "structure",
      "Easy to quote",
      (Math.min(1, h2 / Math.max(2, count / 300)) + (first > 0 && first <= 60 ? 1 : 0) + (long ? 0 : 1) + (listed ? 1 : 0)) / 4,
      20,
      first > 60 || !first ? "Start with a short answer, in 60 words or fewer." : long ? "Break up the long paragraphs." : !listed ? "Add a list or a table." : "Add more section headings.",
    ),
    part("evidence", "Facts and sources", (Math.min(1, figures / 3) + Math.min(1, links / 2)) / 2, 15, links < 2 ? "Link to where your facts come from." : "Add exact figures you can stand behind."),
    part("voice", "Ready to publish", (banned.length ? 0 : 0.5) + (gaps ? 0 : 0.5), 10, banned.length ? "Take out phrases your brand never uses." : "Fill in the parts marked [ADD: …]."),
  ];
  return {
    score: parts.reduce((s, p) => s + p.points, 0),
    words: count,
    parts,
    terms,
    questions,
    banned,
    todo: parts
      .filter((p) => p.tip && p.points < p.out)
      .sort((a, b) => b.out - b.points - (a.out - a.points))
      .map((p) => p.tip),
  };
}
/** Figures in a draft that no source we gave the writer contains. */
export function unbackedFigures(body: string, sources: string[]): string[] {
  const nums = (s: string) => s.replace(/(\d),(?=\d{3})/g, "$1").match(/(?:[£€$]\s?)?\d+(?:\.\d+)?(?:%|\s?\p{L}+)?/gu) ?? [];
  const bare = (n: string) => String(Number(n.match(/\d+(?:\.\d+)?/)?.[0]));
  const known = new Set(sources.flatMap(nums).map(bare));
  const text = body.replace(/^\s*\d+\.\s/gm, "").replace(/\]\([^)]*\)/g, "]");
  // Small plain numbers, such as "3 steps", are not claims.
  return [...new Set(nums(text).filter((n) => !known.has(bare(n)) && (/[£€$%.]/.test(n) || Number(bare(n)) > 12)))];
}
