import type { Metadata } from "next";
import { headers } from "next/headers";
import { runCheck } from "@/app/actions/snapshot";
import { ActionForm, Submit } from "@/components/form";
import { Simple } from "@/components/shell";
import { Turnstile } from "@/components/turnstile";
import { Card, Check, Field, Grid, Input, More, Select, Textarea, TextLink } from "@/components/ui";
import { leads, locations } from "@/lib/config";

export const metadata: Metadata = { title: "Free AI visibility check", description: "See whether ChatGPT and Google AI Mode name your brand. One brand, three questions, no card." };
export default async function CheckPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const q = await searchParams;
  return (
    <Simple wide>
      <h1 className="text-4xl">Does AI recommend you?</h1>
      <p className="mb-6 mt-3 max-w-xl text-lg text-muted">
        We ask ChatGPT and Google AI Mode three questions a customer might ask, and tell you how often they name you. It is free, needs no card and takes about a minute.
      </p>
      <Card>
        <ActionForm action={runCheck} className="space-y-4">
          {Object.entries(q)
            .filter(([k]) => k.startsWith("utm_"))
            .map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
          <Grid>
            <Field label="Brand name" name="brand">
              <Input name="brand" required maxLength={120} />
            </Field>
            <Field label="Website" name="domain">
              <Input name="domain" required placeholder="example.com" />
            </Field>
            <Field label="Work email" name="email" hint="We email you the result too.">
              <Input name="email" type="email" autoComplete="email" required maxLength={254} />
            </Field>
            <Field label="What do you sell?" name="sells" hint="A few words, like “coffee subscriptions”.">
              <Input name="sells" maxLength={80} />
            </Field>
            <Field label="Country" name="country">
              <Select name="country" options={locations.map((l) => ({ value: l.country, label: l.name }))} />
            </Field>
          </Grid>
          <More summary="Write your own questions">
            <Field label="Up to three questions, one per line" name="prompts">
              <Textarea name="prompts" rows={3} />
            </Field>
          </More>
          <Check name="consent" label={leads.consentWording} />
          <Turnstile nonce={(await headers()).get("x-nonce") ?? undefined} />
          <Submit variant="volt" pending="Starting…">
            Check my brand
          </Submit>
          <p className="text-sm text-muted">
            This is a one-off snapshot, up to three a day. We use your email to send the result and, only if you tick the box, tips and offers. See our{" "}
            <TextLink href="/legal/privacy">privacy notice</TextLink>.
          </p>
        </ActionForm>
      </Card>
    </Simple>
  );
}
