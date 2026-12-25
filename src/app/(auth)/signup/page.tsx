import type { Metadata } from "next";
import { signInWithGoogle, signUp } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { Button, Field, Input, Notice, TextLink } from "@/components/ui";
import { optional } from "@/lib/env";
import { one, type SearchParams, safeNext } from "@/lib/next";

export const metadata: Metadata = { title: "Create your account" };
/** Plan, snapshot and campaign details from the marketing site travel in `next`, so they survive confirming the email in the same browser. */
export default async function Signup({ searchParams }: { searchParams: SearchParams }) {
  const q = await searchParams;
  const keep = new URLSearchParams();
  for (const k of ["plan", "snapshot", "currency", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) if (one(q[k])) keep.set(k, one(q[k]).slice(0, 200));
  const next = one(q.next) ? safeNext(one(q.next)) : `/start${keep.size ? `?${keep}` : ""}`;
  const snapshot = next.includes("snapshot=");
  return (
    <>
      <h1 className="mb-2 text-3xl">Create your account</h1>
      <p className="mb-6 text-muted">
        {snapshot
          ? "Your full snapshot is waiting. Confirm your email to see it."
          : "Your 7-day free trial starts when you add a card. We tell you the date and amount of the first payment before you agree."}
      </p>
      <ActionForm action={signUp} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <Field label="Your name" name="name">
          <Input name="name" autoComplete="name" required maxLength={120} />
        </Field>
        <Field label="Work email" name="email">
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password" name="password" hint="At least 10 characters.">
          <Input name="password" type="password" autoComplete="new-password" required minLength={10} aria-describedby="password-hint" />
        </Field>
        <Submit pending="Creating your account…">Create account</Submit>
        <p className="text-sm text-muted">
          By creating an account you agree to our <TextLink href="/legal/terms">terms</TextLink> and <TextLink href="/legal/privacy">privacy notice</TextLink>.
        </p>
      </ActionForm>
      {optional("GOOGLE_SIGN_IN_ENABLED") === "true" && (
        <form action={signInWithGoogle} className="mt-4">
          <input type="hidden" name="next" value={next} />
          <Button variant="secondary" className="w-full">
            Continue with Google
          </Button>
        </form>
      )}
      {next.startsWith("/invite/") && (
        <div className="mt-4">
          <Notice>After you confirm your email, open the invitation link again to join.</Notice>
        </div>
      )}
      <p className="mt-8 text-muted">
        Already have an account? <TextLink href={`/login?next=${encodeURIComponent(next)}`}>Log in</TextLink>
      </p>
    </>
  );
}
