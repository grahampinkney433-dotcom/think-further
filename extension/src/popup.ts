import { type Fetched, judge, type Verdict } from "./citable";

declare const chrome: any;
const app = document.getElementById("app") as HTMLElement;
/** Everything on screen is set as text, never as HTML, because it can hold words from the page being checked. */
function el(tag: string, cls = "", ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}
const show = (...kids: (Node | string)[]) => app.replaceChildren(...kids);
const WORD = { yes: "Yes", partly: "Partly", no: "No" };

async function read(url: string, limit: number): Promise<Fetched> {
  const t = performance.now();
  // No cookies are sent, so this is the page a visitor who is not signed in would get.
  const r = await fetch(url, { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = (await r.text()).slice(0, limit);
  return { status: r.status, headers: r.headers, body, ms: Math.round(performance.now() - t), redirected: r.redirected };
}
async function check() {
  show(el("p", "wait", "Reading the page…"));
  // The query is only used by our own tests. The toolbar button never sets one.
  const asked = Number(new URLSearchParams(location.search).get("tab"));
  const tab = asked ? await chrome.tabs.get(asked) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  const url: string = tab?.url ?? "";
  if (!/^https?:\/\//.test(url)) return show(el("p", "", "Open a normal web page first, then press the button again."));
  const [[shown], page, robots] = await Promise.all([
    // biome-ignore lint/performance/useDomNodeTextContent: only the words a person can see count
    chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => document.body?.innerText.slice(0, 200_000) ?? "" }),
    read(url, 3_000_000),
    read(new URL("/robots.txt", url).href, 500_000).catch(() => null),
  ]);
  draw(url, judge({ url: url.replace(/#.*/, ""), page, robots: robots?.status === 200 ? robots.body : null, seen: shown?.result ?? "" }));
}
function draw(url: string, v: Verdict) {
  const link = el("a", "button", "See what AI says about you") as HTMLAnchorElement;
  link.href = `https://alugence.ai/ai-visibility/?utm_source=extension&utm_medium=popup`;
  link.target = "_blank";
  link.rel = "noopener";
  const again = el("button", "quiet", "Check again");
  again.onclick = () => run();
  const list = el("ul", "problems");
  for (const p of v.problems) list.append(el("li", p.result, el("strong", "", p.label), el("span", "", p.found), ...(p.fix ? [el("span", "fix", `Fix: ${p.fix}`)] : [])));
  const names = el("ul", "bots");
  for (const b of v.bots) names.append(el("li", b.allowed ? "" : "fail", el("span", "", el("strong", "", b.name), ` ${b.by}. ${b.does}.`), el("span", "state", b.allowed ? "Allowed" : "Kept out")));
  const more = (title: string, ...kids: Node[]) => el("details", "", el("summary", "", title), ...kids);
  const good = el("ul", "plain");
  for (const c of v.passed) good.append(el("li", "", c.label));
  show(
    el("p", "eyebrow", new URL(url).hostname),
    el("div", `verdict ${v.word}`, el("h1", "", WORD[v.word]), el("p", "score", el("strong", "", String(v.score)), " out of 100")),
    el("p", "line", v.line),
    v.problems.length ? el("h2", "", `${v.problems.length} ${v.problems.length === 1 ? "thing" : "things"} to fix`) : el("h2", "", "Nothing to fix"),
    list,
    more("Who robots.txt lets in", names),
    more(`What is fine (${v.passed.length})`, good),
    el("p", "small", "This is a technical check. It cannot say whether an assistant will choose to quote the page. Worked out in your browser. Nothing was sent to us."),
    el("div", "row", link, again),
  );
}
const run = () =>
  check().catch(() =>
    show(
      el("p", "", "We could not read this page. Some pages, such as browser settings and the extension store, cannot be checked."),
      el("p", "small", "If it is a normal page, reload it and try again."),
    ),
  );
run();
