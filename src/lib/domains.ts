/** Two-part public suffixes we meet often. Not the full list, so rare suffixes group at the wrong level rather than failing. */
const TWO_PART = new Set(
  "co.uk org.uk me.uk ltd.uk plc.uk ac.uk gov.uk nhs.uk sch.uk net.uk com.au net.au org.au edu.au gov.au id.au co.nz org.nz net.nz govt.nz ac.nz co.za org.za co.in net.in org.in gov.in co.jp ne.jp or.jp ac.jp go.jp com.br net.br org.br gov.br com.mx com.ar com.co com.tr com.sg com.my com.hk com.tw com.cn net.cn org.cn com.pl com.ua co.kr or.kr co.il co.id com.sa com.ae com.eg com.ph com.vn com.pk com.ng co.ke co.th com.es org.es com.pt com.gr myshopify.com blogspot.com wordpress.com github.io netlify.app vercel.app pages.dev web.app".split(
    " ",
  ),
);

export function hostOf(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`).hostname.toLowerCase().replace(/\.$/, "");
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) && !/^[\d.]+$/.test(host) ? host : null;
  } catch {
    return null;
  }
}
/** The registrable domain: shop.example.co.uk becomes example.co.uk. */
export function domainOf(input: string): string | null {
  const host = hostOf(input);
  if (!host) return null;
  const parts = host.split(".");
  return parts.slice(TWO_PART.has(parts.slice(-2).join(".")) ? -3 : -2).join(".");
}
export const isUnder = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

const JUNK = /^(utm_\w+|gclid|gbraid|wbraid|fbclid|msclkid|srsltid|mc_[a-z]+|ref|ref_src|_gl|si|igshid)$/i;
/** One form per page, so the same citation is counted once. Drops tracking parameters, text fragments and trailing slashes. */
export function cleanUrl(input: string): string | null {
  try {
    const u = new URL(input);
    if (!/^https?:$/.test(u.protocol)) return null;
    for (const k of [...u.searchParams.keys()]) if (JUNK.test(k)) u.searchParams.delete(k);
    u.hash = "";
    u.username = u.password = "";
    u.hostname = u.hostname.toLowerCase();
    const path = u.pathname.replace(/\/+$/, "") || "/";
    return `${u.protocol}//${u.host}${path}${u.search}`;
  } catch {
    return null;
  }
}
/** Path only, for joining citations, analytics landing pages and bot hits. */
export const pathOf = (input: string): string => {
  try {
    return new URL(input, "https://x.invalid").pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "/";
  }
};
