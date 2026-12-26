type When = Date | string | number;
const toDate = (v: When): Date => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : new Date(v));

export const date = (v: When, timeZone = "Europe/London"): string => toDate(v).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone });
export const shortDate = (v: When): string => toDate(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });
export const dateTime = (v: When, timeZone = "Europe/London"): string =>
  toDate(v).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone });
export const isoDay = (v: When = Date.now()): string => toDate(v).toISOString().slice(0, 10);
export const addDays = (day: string, n: number): string => isoDay(toDate(day).getTime() + n * 86_400_000);
export const money = (v: number, currency: string): string => {
  const whole = Number.isInteger(v) || Math.abs(v) >= 1000;
  return v.toLocaleString("en-GB", {
    style: "currency",
    currency: currency.toUpperCase(),
    currencyDisplay: /^usd$/i.test(currency) ? "narrowSymbol" : "symbol",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  });
};
export const number = (v: number): string => v.toLocaleString("en-GB", { maximumFractionDigits: 1 });
export const percent = (v: number | null | undefined, digits = 0): string => (v === null || v === undefined ? "No data" : `${(v * 100).toFixed(digits)}%`);
export const plural = (n: number, one: string, many = `${one}s`): string => `${number(n)} ${n === 1 ? one : many}`;
export function ago(v: When, now = Date.now()): string {
  const mins = Math.round((now - toDate(v).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${plural(mins, "minute")} ago`;
  if (mins < 48 * 60) return `${plural(Math.round(mins / 60), "hour")} ago`;
  return `${plural(Math.round(mins / 1440), "day")} ago`;
}
