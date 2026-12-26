import type { Metadata } from "next";
import { PublicPage } from "@/components/public-page";
import { docHtml, splitTitle } from "@/lib/markdown";
import { pageText } from "@/lib/public-docs";

export const metadata: Metadata = { title: "What's new" };
export const dynamic = "force-dynamic";
export default function Changelog() {
  const { title, body } = splitTitle(pageText("changelog"), "What's new");
  return (
    <PublicPage title={title}>
      <div className="prose-doc" dangerouslySetInnerHTML={{ __html: docHtml(body) }} />
    </PublicPage>
  );
}
