import type { Metadata } from "next";
import type { ReactNode } from "react";
import { setTheme } from "@/app/actions/auth";
import { Lockup } from "@/components/brand";
import { BarList, LineChart } from "@/components/chart";
import { Arrow, Badge, Button, Card, Check, EmptyState, EvidenceTag, Field, Grid, Input, Meter, Notice, PageHeader, Select, Stack, Stat, Table, Td, Term, Textarea, TextLink } from "@/components/ui";
import { addDays, isoDay } from "@/lib/format";

export const metadata: Metadata = { title: "Style guide", robots: { index: false } };
const SWATCHES = [
  ["Page", "bg-page"],
  ["Card", "bg-card"],
  ["Sunk", "bg-sunk"],
  ["Line", "bg-line"],
  ["Ink", "bg-ink"],
  ["Ink 2", "bg-ink-2"],
  ["Paper", "bg-paper"],
  ["Mist", "bg-mist"],
  ["Signal Indigo", "bg-indigo"],
  ["Indigo hover", "bg-indigo-deep"],
  ["Volt", "bg-volt"],
  ["Beam", "bg-beam"],
  ["Good", "bg-good"],
  ["Warning", "bg-warn"],
  ["Bad", "bg-bad"],
];
const wave = (base: number, amp: number, phase: number) =>
  Array.from({ length: 28 }, (_, i) => ({
    day: addDays(isoDay("2026-11-01"), i),
    value: base + amp * Math.sin(i / 4 + phase) + i * 0.003,
    low: base + amp * Math.sin(i / 4 + phase) + i * 0.003 - 0.07,
    high: base + amp * Math.sin(i / 4 + phase) + i * 0.003 + 0.07,
  }));
const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-4">
    <h2 className="border-b border-line pb-2 text-2xl">{title}</h2>
    {children}
  </section>
);
/** Every value on this page is an example, used only to show how components look. */
export default function Styleguide() {
  return (
    <main id="main" className="mx-auto max-w-6xl space-y-12 p-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Lockup height={40} product />
        <form action={setTheme} className="flex gap-2">
          <Button variant="secondary" small name="theme" value="light">
            Light
          </Button>
          <Button variant="secondary" small name="theme" value="dark">
            Dark
          </Button>
        </form>
      </div>
      <PageHeader
        eyebrow="Brand system v1.0"
        title={
          <>
            The parts we build <span className="text-beam">everything</span> from
          </>
        }
        intro="Example values only. Nothing on this page is a real measurement."
      />
      <Section title="Colour">
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">
          {SWATCHES.map(([n, c]) => (
            <li key={n}>
              <div className={`h-16 rounded-control border border-line ${c}`} />
              <span className="text-sm">{n}</span>
            </li>
          ))}
        </ul>
        <div className="on-ink fine-grid rounded-card bg-ink p-8">
          <Lockup on="dark" height={40} />
          <p className="mt-4 max-w-lg text-mist">
            Links on Ink are{" "}
            <a href="#main" className="text-beam-bright">
              Beam
            </a>{" "}
            or white, never Indigo.
          </p>
        </div>
      </Section>
      <Section title="Type">
        <p className="eyebrow text-beam">Label, IBM Plex Mono</p>
        <p className="font-display text-5xl font-semibold tracking-tight">Space Grotesk for headings</p>
        <h1 className="text-3xl">Page heading</h1>
        <h2 className="text-xl">Card heading</h2>
        <p className="max-w-prose">
          IBM Plex Sans for reading. Plain words first, with a <Term k="mention_rate">definition</Term> on hover or focus.{" "}
          <span className="text-muted">Secondary text is quieter but still easy to read.</span> <TextLink href="#main">A link</TextLink>.
        </p>
      </Section>
      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button">Primary</Button>
          <Button type="button" variant="volt">
            Start free trial <Arrow />
          </Button>
          <Button type="button" variant="secondary">
            Secondary
          </Button>
          <Button type="button" variant="quiet">
            Quiet
          </Button>
          <Button type="button" variant="danger">
            Delete
          </Button>
          <Button type="button" disabled>
            Disabled
          </Button>
          <Button type="button" small variant="secondary">
            Small
          </Button>
        </div>
      </Section>
      <Section title="Forms">
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Website" name="sg-site" hint="Just the domain is fine.">
              <Input name="sg-site" placeholder="example.com" />
            </Field>
            <Field label="Country" name="sg-country">
              <Select name="sg-country" options={["United Kingdom", "Ireland"]} />
            </Field>
            <Field label="Notes" name="sg-notes">
              <Textarea name="sg-notes" rows={3} />
            </Field>
            <Check name="sg-check" label="Tell me when something changes" />
          </div>
        </Card>
      </Section>
      <Section title="Numbers and evidence">
        <Grid cols={3}>
          <Stat hero label={<Term k="alugence_score" />} value="64" evidence="Observed" trend={{ direction: "up", text: "6 points in 28 days", good: true }} detail="From 1,120 answers" href="#main" />
          <Stat label="Declared by customers" value="18%" evidence="Declared" trend={{ direction: "flat", text: "No clear change" }} />
          <Stat label="Revenue to win" value="£1,200 to £3,900" evidence="Estimated" detail="A month, on your assumptions" />
        </Grid>
        <div className="flex flex-wrap gap-2">
          <EvidenceTag kind="Observed" />
          <EvidenceTag kind="Declared" />
          <EvidenceTag kind="Estimated" />
          <Badge>Neutral</Badge>
          <Badge tone="good">Fixed</Badge>
          <Badge tone="warn">Check</Badge>
          <Badge tone="bad">Wrong</Badge>
          <Badge tone="beam">You</Badge>
        </div>
        <Meter value={0.62} label="Example meter" />
      </Section>
      <Section title="Charts">
        <Card title="Mention rate" note="Your brand is Beam and thicker, with its 95% interval shaded.">
          <LineChart
            title="Example mention rate"
            series={[
              { name: "Fernbrook Coffee", own: true, points: wave(0.45, 0.06, 0) },
              { name: "Old Quay Roasters", points: wave(0.58, 0.04, 2) },
              { name: "Kettle Lane", points: wave(0.38, 0.05, 4) },
              { name: "Brightbean", points: wave(0.22, 0.04, 1) },
            ]}
            notes={[{ day: "2026-11-15", text: "New product page" }]}
          />
        </Card>
        <Card title="Share of voice">
          <BarList
            title="Example share of voice"
            rows={[
              { label: "Old Quay Roasters", value: 0.34 },
              { label: "Fernbrook Coffee", value: 0.27, own: true },
              { label: "Kettle Lane", value: 0.22 },
              { label: "Brightbean", value: 0.17 },
            ]}
          />
        </Card>
      </Section>
      <Section title="Tables">
        <Card>
          <Table caption="Example prompts" head={["Prompt", "Mention rate", "Position", "State"]}>
            {[
              ["best coffee subscription in the uk", "62%", "1.8", "good"],
              ["coffee gift ideas under £30", "14%", "3.2", "warn"],
            ].map(([a, b, c, d]) => (
              <tr key={a}>
                <Td>{a}</Td>
                <Td>{b}</Td>
                <Td>{c}</Td>
                <Td>
                  <Badge tone={d as "good"}>{d === "good" ? "Strong" : "Weak"}</Badge>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      </Section>
      <Section title="States">
        <Stack>
          <Notice title="For information">Google puts clicks from AI Overviews in Organic Search, so they cannot be separated.</Notice>
          <Notice tone="good" title="Saved">
            Your changes are live.
          </Notice>
          <Notice tone="warn" title="Partly complete">
            3 of 4 engines have answered.
          </Notice>
          <Notice tone="bad" title="We could not reach the site">
            Check the address and try again.
          </Notice>
          <EmptyState title="No prompts yet" action={<Button type="button">Add prompts</Button>}>
            Add the questions your customers ask, and we will check them every day.
          </EmptyState>
        </Stack>
      </Section>
    </main>
  );
}
