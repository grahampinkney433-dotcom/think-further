import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL } from "@/lib/public-docs";
import { Lockup } from "./brand";

const LINKS: [string, string][] = [
  ["/docs", "Help"],
  ["/changelog", "What's new"],
  ["/security", "Security"],
  ["/status", "Status"],
  ...LEGAL.map(([slug, name]): [string, string] => [`/legal/${slug}`, name]),
];

/** The frame round every page that anyone can read without signing in. */
export function PublicPage({ title, children, intro }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <>
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-4xl items-center justify-between p-4">
          <Link href="/start" className="text-text no-underline">
            <Lockup height={28} product />
          </Link>
          <Link href="/start" className="text-link underline">
            Open the app
          </Link>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-4xl p-6 py-10">
        <h1 className="text-3xl">{title}</h1>
        {intro && <div className="mt-2 text-muted">{intro}</div>}
        <div className="mt-6">{children}</div>
      </main>
      <PublicFooter />
    </>
  );
}
export function PublicFooter() {
  return (
    <footer className="border-t border-line">
      <nav aria-label="About Alugence" className="mx-auto flex max-w-4xl flex-wrap gap-x-5 gap-y-1 p-6 text-sm">
        {LINKS.map(([href, name]) => (
          <Link key={href} href={href} className="py-1 text-muted underline">
            {name}
          </Link>
        ))}
      </nav>
    </footer>
  );
}
