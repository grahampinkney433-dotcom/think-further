import type { Metadata } from "next";
import { stopEmails } from "@/app/actions/report";
import { ActionForm, Submit } from "@/components/form";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Stop these emails", robots: { index: false } };
/** A button, not an instant change, because email scanners open every link. */
export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t = "" } = await searchParams;
  return (
    <main id="main" className="mx-auto max-w-md px-4 py-24">
      <Card title="Stop these emails?" note="This stops only the kind of email you came from. Anything else you get from us stays the same.">
        <ActionForm action={stopEmails.bind(null, String(t))}>
          <Submit>Yes, stop them</Submit>
        </ActionForm>
      </Card>
    </main>
  );
}
