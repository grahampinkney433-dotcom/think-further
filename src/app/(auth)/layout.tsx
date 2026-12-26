import type { ReactNode } from "react";
import { Lockup } from "@/components/brand";
import { PublicFooter } from "@/components/public-page";
import { marketingUrl } from "@/lib/env";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="on-ink fine-grid flex flex-col justify-between gap-10 bg-ink p-6 text-paper lg:p-12">
        <a href={marketingUrl()} className="text-paper no-underline">
          <Lockup on="dark" height={36} product />
        </a>
        <div className="hidden max-w-md lg:block">
          <p className="eyebrow mb-4 text-mist">AI search</p>
          <p className="font-display text-4xl font-semibold leading-tight tracking-tight text-white">
            Does AI recommend you, and is it <span className="text-beam-bright">making you money?</span>
          </p>
          <p className="mt-4 text-lg text-mist">Track the questions your customers ask ChatGPT, Gemini, Google and Perplexity. See who gets named, and what to fix.</p>
        </div>
        <p className="hidden text-sm text-mist lg:block">Every number links to the answers behind it.</p>
      </aside>
      <div className="flex flex-col">
        <main id="main" className="flex grow items-center justify-center p-6 lg:p-12">
          <div className="w-full max-w-md">{children}</div>
        </main>
        <PublicFooter />
      </div>
    </div>
  );
}
