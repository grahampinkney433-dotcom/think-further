import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { appUrl, isProduction } from "@/lib/env";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: { default: "Alugence AI Visibility", template: "%s · Alugence AI Visibility" },
  description: "See how AI assistants describe, rank and cite your brand, and what it is worth.",
  robots: isProduction() ? undefined : { index: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Shared reports are always light, because a customer's own colours are chosen and checked against white.
  const shared = (await headers()).get("x-path")?.startsWith("/s/");
  const theme = shared ? "light" : (await cookies()).get("theme")?.value;
  return (
    <html lang="en-GB" data-theme={theme === "dark" || theme === "light" ? theme : undefined}>
      <body>
        <a href="#main" className="skip-link rounded-control bg-ink px-4 py-2 text-white">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
