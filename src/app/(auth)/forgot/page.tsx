import type { Metadata } from "next";
import { forgot } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { Field, Input, TextLink } from "@/components/ui";

export const metadata: Metadata = { title: "Reset your password" };
export default function Forgot() {
  return (
    <>
      <h1 className="mb-6 text-3xl">Reset your password</h1>
      <ActionForm action={forgot} className="space-y-4">
        <Field label="Email" name="email">
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Submit>Send me a link</Submit>
      </ActionForm>
      <p className="mt-8">
        <TextLink href="/login">Back to log in</TextLink>
      </p>
    </>
  );
}
