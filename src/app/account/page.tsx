import type { Metadata } from "next";
import { saveProfile, signOut } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { Simple } from "@/components/shell";
import { Button, Card, Field, Input, PageHeader, Select, Stack, TextLink } from "@/components/ui";
import { requireUser } from "@/services/auth";

export const metadata: Metadata = { title: "Your account" };
export default async function Account() {
  const user = await requireUser("/account");
  return (
    <Simple>
      <PageHeader title="Your account" intro={user.email} />
      <Stack>
        <Card>
          <ActionForm action={saveProfile} className="space-y-4">
            <Field label="Name" name="name">
              <Input name="name" defaultValue={user.name ?? ""} maxLength={120} />
            </Field>
            <Field label="Your role" name="homeRole" hint="Changes what your home page shows first.">
              <Select
                name="homeRole"
                defaultValue={user.homeRole}
                options={[
                  { value: "owner", label: "Business owner" },
                  { value: "marketer", label: "Marketer" },
                  { value: "agency", label: "Agency or consultant" },
                  { value: "ecommerce", label: "Ecommerce manager" },
                ]}
              />
            </Field>
            <Submit>Save</Submit>
          </ActionForm>
        </Card>
        <Card title="Security">
          <div className="flex flex-wrap items-center gap-4">
            <TextLink href="/account/password">Change your password</TextLink>
            <form action={signOut}>
              <Button variant="secondary">Log out</Button>
            </form>
          </div>
        </Card>
      </Stack>
    </Simple>
  );
}
