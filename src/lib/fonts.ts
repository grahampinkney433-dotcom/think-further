/** Fonts a customer can choose for reports. All are open-licence and served by us, so nothing is loaded from another company. */
export const FONTS = {
  "Space Grotesk": "space-grotesk",
  "IBM Plex Sans": "ibm-plex-sans",
  Inter: "custom/inter",
  "Open Sans": "custom/open-sans",
  "Source Sans 3": "custom/source-sans-3",
  Montserrat: "custom/montserrat",
  Lora: "custom/lora",
  Merriweather: "custom/merriweather",
  "Playfair Display": "custom/playfair-display",
} as const;
export type FontName = keyof typeof FONTS;
export const fontName = (v: string | null | undefined, fallback: FontName): FontName => (v && v in FONTS ? (v as FontName) : fallback);
