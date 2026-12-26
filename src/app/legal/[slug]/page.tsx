import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicPage } from "@/components/public-page";
import { Notice } from "@/components/ui";
import { date } from "@/lib/format";
import { docHtml, splitTitle } from "@/lib/markdown";
import { isLegal, legalApproved, legalText } from "@/lib/public-docs";

type Props = { params: Promise<{ slug: string }> };
export const dynamic = "force-dynamic"; // the company's details come from the environment
const load = async (p: Props["params"]) => {
  const { slug } = await p;
  if (!isLegal(slug)) notFound();
  return splitTitle(legalText(slug), slug);
};
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await load(params)).title };
}
export default async function Legal({ params }: Props) {
  const { title, body } = await load(params);
  const approved = legalApproved();
  return (
    <PublicPage title={title} intro={approved ? `In force from ${date(approved)}` : undefined}>
      {!approved && (
        <Notice tone="warn" title="Draft">
          This page has not been checked by a lawyer yet and is not in force.
        </Notice>
      )}
      <div className="prose-doc mt-6" dangerouslySetInnerHTML={{ __html: docHtml(body) }} />
    </PublicPage>
  );
}
