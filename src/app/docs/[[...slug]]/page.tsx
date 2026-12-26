import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Lockup } from "@/components/brand";
import { PublicFooter } from "@/components/public-page";
import { cx } from "@/components/ui";
import { appUrl } from "@/lib/env";
import { HELP, helpName, helpText, isHelp } from "@/lib/help";
import { docHtml, splitTitle } from "@/lib/markdown";

type Props = { params: Promise<{ slug?: string[] }> };
const slugOf = async (p: Props["params"]) => {
  const { slug = [] } = await p;
  if (slug.length > 1 || (slug[0] && !isHelp(slug[0]))) notFound();
  return slug[0] ?? "start";
};
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `${helpName(await slugOf(params))} · Help` };
}
export default async function Help({ params }: Props) {
  const slug = await slugOf(params);
  const { title, body } = splitTitle(helpText(slug, appUrl()), helpName(slug));
  return (
    <>
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between p-4">
          <Link href="/docs" className="text-text no-underline">
            <Lockup height={28} product />
          </Link>
          <Link href="/start" className="text-link underline">
            Open the app
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-6xl gap-10 p-6 lg:grid lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Help pages" className="mb-8 lg:mb-0">
          <details open className="space-y-5 lg:sticky lg:top-6">
            <summary className="mb-4 font-medium lg:hidden">All help pages</summary>
            {HELP.map((g) => (
              <div key={g.title}>
                <p className="text-sm text-muted">{g.title}</p>
                <ul className="mt-1">
                  {g.pages.map(([s, name]) => (
                    <li key={s}>
                      <Link
                        href={`/docs/${s}`}
                        aria-current={s === slug ? "page" : undefined}
                        className={cx("block rounded-control px-2 py-1.5 no-underline", s === slug ? "bg-beam-soft font-medium text-beam" : "text-text hover:bg-sunk")}
                      >
                        {name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
        </nav>
        <main id="main" className="min-w-0">
          <h1 className="text-3xl">{title}</h1>
          <div className="prose-doc mt-4 max-w-3xl" dangerouslySetInnerHTML={{ __html: docHtml(body) }} />
        </main>
      </div>
      <PublicFooter />
    </>
  );
}
