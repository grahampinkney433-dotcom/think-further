import type { Metadata } from "next";
import { setPassword } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { Simple } from "@/components/shell";
import { Card, Field, Input, PageHeader, TextLink } from "@/components/ui";
import { requireUser } from "@/services/auth";

export const metadata: Metadata = { title: "Set a new password" };
export default async function Password() {
  await requireUser("/account/password");
  return (
    <Simple>
      <PageHeader title="Set a new password" />
      <Card>
        <ActionForm action={setPassword} className="space-y-4">
          <Field label="New password" name="password" hint="At least 10 characters.">
            <Input name="password" type="password" autoComplete="new-password" minLength={10} required />
          </Field>
          <Submit>Save password</Submit>
        </ActionForm>
      </Card>
      <p className="mt-6">
        <TextLink href="/start">Go to your home page</TextLink>
      </p>
    </Simple>
  );
}
