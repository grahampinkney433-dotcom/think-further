import { brand } from "@brand/tokens";
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Alugence AI Visibility",
    short_name: "Alugence",
    start_url: "/start",
    display: "standalone",
    background_color: brand.paper,
    theme_color: brand.ink,
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
