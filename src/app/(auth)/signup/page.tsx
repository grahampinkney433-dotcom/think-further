import type { Metadata } from "next";
import { cookies } from "next/headers";
import { signInWithGoogle, signUp, startTrialSignup } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { Button, Check, Field, Input, Notice, TextLink } from "@/components/ui";
import { leads, PAID_PLAN_IDS, plan, plans } from "@/lib/config";
import { optional } from "@/lib/env";
import { one, type SearchParams, safeNext } from "@/lib/next";
import { TRIAL_PLAN } from "@/services/billing";
import { leadEmail } from "@/services/leads";

export const metadata: Metadata = { title: "Create your account" };
/** Plan, snapshot and campaign details from the marketing site travel in `next`, so they survive confirming the email in the same browser. */
export default async function Signup({ searchParams }: { searchParams: SearchParams }) {
  const q = await searchParams;
  const keep = new URLSearchParams();
  for (const k of ["plan", "snapshot", "currency", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) if (one(q[k])) keep.set(k, one(q[k]).slice(0, 200));
  const next = one(q.next) ? safeNext(one(q.next)) : `/start${keep.size ? `?${keep}` : ""}`;
  const bigger = PAID_PLAN_IDS.find((id) => id !== TRIAL_PLAN && next.includes(`plan=${id}`));
  const invited = next.startsWith("/invite/");
  // A signed reference from our own email or website, or the cookie left by step 1 or the free check.
  const known = invited ? null : ((await leadEmail(one(q.lead))) ?? (await leadEmail((await cookies()).get("lead")?.value)));
  if (!invited && (!known || one(q.step) === "1"))
    return (
      <>
        <p className="mb-1 text-sm text-muted">Step 1 of 4</p>
        <h1 className="mb-2 text-3xl">
          {bigger ? (
            `Get started with ${plan(bigger).name}`
          ) : (
            <>
              Start your <span className="whitespace-nowrap">{plans.trialDays}-day</span> free trial
            </>
          )}
        </h1>
        <p className="mb-6 text-muted">
          Start with your email. Then you set a password, add your brand and{" "}
          {bigger
            ? `pay for the first month. Not sure yet? You can start with the ${plans.trialDays}-day free trial of ${plan(TRIAL_PLAN).name} instead.`
            : "enter a card. You see the date and amount of the first payment before the card."}
        </p>
        <ActionForm action={startTrialSignup} className="space-y-4">
          <input type="hidden" name="next" value={next} />
          <Field label="Work email" name="email">
            <Input name="email" type="email" autoComplete="email" required maxLength={254} defaultValue={known ?? ""} />
          </Field>
          <Check name="consent" label={leads.consentWording} />
          <Submit className="w-full" pending="One moment…">
            Continue
          </Submit>
          <p className="text-sm text-muted">
            We keep your email so that we can help you finish signing up. See our <TextLink href="/legal/privacy">privacy notice</TextLink>.
          </p>
        </ActionForm>
        <Google next={next} />
        <Existing next={next} />
      </>
    );
  return (
    <>
      {!invited && <p className="mb-1 text-sm text-muted">Step 2 of 4</p>}
      <h1 className="mb-2 text-3xl">Create your account</h1>
      <p className="mb-6 text-muted">
        {invited ? "Then you can join the workspace you were invited to." : bigger ? "Next, tell us which brand to track." : "Your trial starts when you add a card, two steps from here."}
      </p>
      <ActionForm action={signUp} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <Field label="Work email" name="email">
          <Input name="email" type="email" autoComplete="email" required maxLength={254} defaultValue={known ?? ""} />
        </Field>
        <Field label="Your name" name="name">
          <Input name="name" autoComplete="name" required maxLength={120} />
        </Field>
        <Field label="Password" name="password" hint="At least 10 characters.">
          <Input name="password" type="password" autoComplete="new-password" required minLength={10} aria-describedby="password-hint" />
        </Field>
        <Submit className="w-full" pending="Creating your account…">
          Create account
        </Submit>
        <p className="text-sm text-muted">
          By creating an account you agree to our <TextLink href="/legal/terms">terms</TextLink> and <TextLink href="/legal/privacy">privacy notice</TextLink>.
        </p>
      </ActionForm>
      {invited && <Google next={next} />}
      {invited && (
        <div className="mt-4">
          <Notice>After you confirm your email, open the invitation link again to join.</Notice>
        </div>
      )}
      <Existing next={next} />
    </>
  );
}
const Google = ({ next }: { next: string }) =>
  optional("GOOGLE_SIGN_IN_ENABLED") === "true" ? (
    <form action={signInWithGoogle} className="mt-4">
      <input type="hidden" name="next" value={next} />
      <Button variant="secondary" className="w-full">
        Continue with Google
      </Button>
    </form>
  ) : null;
const Existing = ({ next }: { next: string }) => (
  <p className="mt-8 text-muted">
    Already have an account? <TextLink href={`/login?next=${encodeURIComponent(next)}`}>Log in</TextLink>
  </p>
);
