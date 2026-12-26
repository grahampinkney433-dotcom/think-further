import type { Metadata } from "next";
import { begin } from "@/app/actions/onboarding";
import { ActionForm, Submit } from "@/components/form";
import { Simple } from "@/components/shell";
import { Card, Field, Input, PageHeader, Select, TextLink } from "@/components/ui";
import { LANGUAGE_NAMES, locations } from "@/lib/config";
import { one, type SearchParams } from "@/lib/next";
import { requireUser, workspacesOf } from "@/services/auth";
import { snapshotSummary } from "@/services/snapshots";

export const metadata: Metadata = { title: "Set up your brand" };
export default async function Onboarding({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser("/onboarding");
  const q = await searchParams;
  const [snapshot, spaces] = await Promise.all([one(q.snapshot) ? snapshotSummary(one(q.snapshot)) : null, workspacesOf(user.id)]);
  const demo = spaces.find((w) => w.is_demo)?.projects[0];
  return (
    <Simple>
      <PageHeader eyebrow="Step 3 of 4" title="Which brand do you want to track?" intro="Next you start your trial or plan. Then we find your competitors and suggest questions to track." />
      <Card>
        <ActionForm action={begin} className="space-y-4">
          <input type="hidden" name="plan" value={one(q.plan)} />
          <input type="hidden" name="currency" value={one(q.currency)} />
          <input type="hidden" name="snapshot" value={one(q.snapshot)} />
          <Field label="Your website" name="domain" hint="Just the domain is fine, like example.com.">
            <Input name="domain" required defaultValue={snapshot?.domain ?? ""} autoComplete="url" />
          </Field>
          <Field label="Your brand name" name="brand" hint="As customers would write it.">
            <Input name="brand" required maxLength={120} defaultValue={snapshot?.brand ?? ""} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Main country" name="country">
              <Select name="country" defaultValue={snapshot?.country ?? "GB"} options={locations.map((l) => ({ value: l.country, label: l.name }))} />
            </Field>
            <Field label="Language" name="language">
              <Select name="language" defaultValue="en" options={Object.entries(LANGUAGE_NAMES).map(([value, label]) => ({ value, label }))} />
            </Field>
          </div>
          <Submit pending="Setting up…">Continue</Submit>
        </ActionForm>
      </Card>
      <p className="mt-6 text-muted">
        Been invited to a workspace? Open the link in your invitation email.
        {demo && (
          <>
            {" "}
            Or <TextLink href={`/p/${demo.id}`}>look around the demo first</TextLink>.
          </>
        )}
      </p>
    </Simple>
  );
}
