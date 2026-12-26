import type { Metadata } from "next";
import { signIn, signInWithGoogle, signInWithSso } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { Button, Field, Input, More, Notice, TextLink } from "@/components/ui";
import { optional } from "@/lib/env";
import { comingSoon } from "@/lib/features";
import { one, type SearchParams, safeNext } from "@/lib/next";

export const metadata: Metadata = { title: "Log in" };
export default async function Login({ searchParams }: { searchParams: SearchParams }) {
  const q = await searchParams;
  const next = safeNext(one(q.next));
  return (
    <>
      <h1 className="mb-6 text-3xl">Log in</h1>
      {one(q.problem) === "link" && (
        <div className="mb-4">
          <Notice tone="warn">That link has expired or was already used. Log in, or ask for a new one.</Notice>
        </div>
      )}
      {one(q.problem) === "sso" && (
        <div className="mb-4">
          <Notice tone="warn">That workspace needs your company account. Choose “Use single sign-on” below.</Notice>
        </div>
      )}
      <ActionForm action={signIn} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <Field label="Email" name="email">
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password" name="password">
          <Input name="password" type="password" autoComplete="current-password" required />
        </Field>
        <div className="flex items-center justify-between">
          <Submit pending="Logging in…">Log in</Submit>
          <TextLink href="/forgot">Forgotten your password?</TextLink>
        </div>
      </ActionForm>
      {optional("GOOGLE_SIGN_IN_ENABLED") === "true" && (
        <form action={signInWithGoogle} className="mt-4">
          <input type="hidden" name="next" value={next} />
          <Button variant="secondary" className="w-full">
            Continue with Google
          </Button>
        </form>
      )}
      {!comingSoon("sso") && (
        <More summary="Use single sign-on">
          <ActionForm action={signInWithSso} className="space-y-3">
            <Field label="Work email" name="sso-email">
              <Input name="email" id="sso-email" type="email" autoComplete="email" required />
            </Field>
            <Submit variant="secondary">Continue</Submit>
          </ActionForm>
        </More>
      )}
      <p className="mt-8 text-muted">
        New here? <TextLink href={`/signup?next=${encodeURIComponent(next)}`}>Create an account</TextLink>
      </p>
    </>
  );
}
