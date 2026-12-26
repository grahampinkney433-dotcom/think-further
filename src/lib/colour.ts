import { brand } from "@brand/tokens";

export const isColour = (v: string): boolean => /^#[0-9a-f]{6}$/i.test(v);
const light = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast between two colours, from 1 to 21. */
export const contrast = (a: string, b: string): number => {
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** White or ink, whichever reads better on this colour. A few mid greys need pure black to pass. */
export function textOn(hex: string): string {
  const best = contrast(hex, brand.white) >= contrast(hex, brand.ink) ? brand.white : brand.ink;
  return contrast(hex, best) >= 4.5 ? best : "#000000"; // brand-lint:allow
}
/** A customer's colour made dark enough to use for text and lines on white. */
export function readable(hex: string, ratio = 4.5): string {
  let c = hex;
  for (let i = 0; i < 20 && contrast(c, brand.white) < ratio; i++)
    c = `#${[1, 3, 5]
      .map((k) =>
        Math.round(Number.parseInt(c.slice(k, k + 2), 16) * 0.88)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
  return c;
}
