export type Rule = { allow: boolean; path: string };
export type Robots = { groups: Map<string, Rule[]>; sitemaps: string[] };
export type Verdict = { allowed: boolean; rule: string | null; group: string | null };

/** Reads robots.txt as RFC 9309 describes. Lines before the first user agent are ignored. */
export function parseRobots(body: string): Robots {
  const groups = new Map<string, Rule[]>();
  const sitemaps: string[] = [];
  let names: string[] = [];
  let open = false;
  for (const raw of body
    .replace(/^\uFEFF/, "")
    .slice(0, 500_000)
    .split(/\r\n|\r|\n/)) {
    const m = raw.replace(/#.*/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase(),
      value = m[2];
    if (key === "sitemap") {
      if (value) sitemaps.push(value);
    } else if (key === "user-agent") {
      if (!open) names = [];
      open = true;
      const name = value.toLowerCase().replace(/\/.*$/, "").trim();
      names.push(name);
      if (!groups.has(name)) groups.set(name, []);
    } else if (key === "allow" || key === "disallow") {
      open = false;
      for (const n of names) if (value) groups.get(n)?.push({ allow: key === "allow", path: value });
    }
  }
  return { groups, sitemaps };
}
const tidy = (s: string): string => {
  try {
    return encodeURI(decodeURI(s));
  } catch {
    return s;
  }
};
function matches(pattern: string, path: string): boolean {
  const end = pattern.endsWith("$");
  const parts = tidy(end ? pattern.slice(0, -1) : pattern).split("*");
  const target = tidy(path);
  if (!target.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const p of parts.slice(1, -1)) {
    const i = target.indexOf(p, at);
    if (i < 0) return false;
    at = i + p.length;
  }
  if (parts.length === 1) return !end || at === target.length;
  const last = parts[parts.length - 1];
  return end ? target.length - last.length >= at && target.endsWith(last) : target.indexOf(last, at) >= 0;
}
/** The longest matching rule wins, and allow wins a tie. A named group replaces the * group completely. */
export function robotsAllow(r: Robots, bot: string, path: string): Verdict {
  const name = r.groups.has(bot.toLowerCase()) ? bot.toLowerCase() : r.groups.has("*") ? "*" : null;
  if (!name) return { allowed: true, rule: null, group: null };
  let best: Rule | null = null;
  for (const rule of r.groups.get(name) ?? []) if (matches(rule.path, path) && (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow))) best = rule;
  return { allowed: best?.allow ?? true, rule: best ? `${best.allow ? "Allow" : "Disallow"}: ${best.path}` : null, group: name };
}
