import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Refresh } from "@/components/form";
import { Simple } from "@/components/shell";
import { Badge, ButtonLink, Card, EvidenceTag, More, Stack, Stat } from "@/components/ui";
import { engineName, plan, plans } from "@/lib/config";
import { date, plural } from "@/lib/format";
import { currentUser } from "@/services/auth";
import { trialTerms } from "@/services/billing";
import { orgContext } from "@/services/context";
import { SNAPSHOT_ENGINES, type SnapshotResult, snapshotByToken } from "@/services/snapshots";

export const metadata: Metadata = { title: "Your snapshot", robots: { index: false } };
export default async function Snapshot({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string>> }) {
  const { token } = await params;
  const q = await searchParams;
  const s = await snapshotByToken(token);
  if (!s) notFound();
  // The link is the key: it was given, and emailed, only to whoever asked for the check.
  const user = await currentUser();
  const mine = user && s.organisation_id ? await orgContext(user.id, s.organisation_id).catch(() => null) : null;
  const r = s.result as SnapshotResult | null;
  if (s.status === "queued" || s.status === "running")
    return (
      <Simple>
        <div role="status" className="py-12 text-center">
          <h1 className="text-3xl">Asking about {s.brand}</h1>
          <p className="mt-3 text-muted">We are asking {SNAPSHOT_ENGINES.map(engineName).join(" and ")} three questions each. This usually takes a minute.</p>
          <Refresh seconds={4} />
        </div>
      </Simple>
    );
  if (s.status === "failed" || !r)
    return (
      <Simple>
        <h1 className="text-3xl">We could not finish this check</h1>
        <p className="my-4">The AI services did not answer in time. Nothing is wrong with your website.</p>
        <ButtonLink href="/check">Try again</ButtonLink>
      </Simple>
    );
  return (
    <Simple wide>
      <p className="mb-2 text-sm text-muted">
        {s.domain}, {date(s.created_at)}
      </p>
      <h1 className="text-4xl">{r.mentioned ? `AI named ${s.brand} in ${r.mentioned} of ${r.checked} answers` : `AI did not name ${s.brand} in ${plural(r.checked, "answer")}`}</h1>
      <Stack className="mt-6 space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Stat hero label="Headline score" value={r.score ?? "No data"} evidence="Observed" detail="Out of 100" />
          <Card title="Read this with care">
            <p>This is a small sample: {plural(r.checked, "answer")}. AI answers change from one time to the next, so treat it as a first look. Daily tracking gives you a number you can rely on.</p>
          </Card>
        </div>
        {r.others.length > 0 && (
          <Card title={r.mentioned ? "Who else AI named" : "Who AI named instead"}>
            <ul className="space-y-1">
              {r.others.map((o) => (
                <li key={o.name} className="flex justify-between gap-4">
                  <span>{o.name}</span>
                  <span className="text-muted">
                    {o.answers} of {r.checked} answers
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title="Every answer" action={<EvidenceTag kind="Observed" />}>
          <div className="divide-y divide-line">
            {r.answers.map((a, i) => (
              <div key={i} className="py-4 first:pt-0">
                <p className="flex flex-wrap items-center gap-2">
                  <strong>{a.prompt}</strong>
                  <span className="text-muted">{engineName(a.engine)}</span>
                  {a.mentioned ? <Badge tone="good">Named{a.position ? `, position ${a.position}` : ""}</Badge> : <Badge tone="warn">Not named</Badge>}
                  {a.cited && <Badge tone="good">Links to you</Badge>}
                </p>
                {a.quote && <blockquote className="mt-2 border-l-2 border-beam pl-3">{a.quote}</blockquote>}
                <More summary="Read the answer">
                  <p className="whitespace-pre-wrap">{a.text}</p>
                  {a.sources.length > 0 && (
                    <ul className="mt-3 text-sm">
                      {a.sources.map((x) => (
                        <li key={x.url}>
                          <a href={x.url} target="_blank" rel="noopener noreferrer nofollow" className="text-link underline">
                            {x.title || x.url}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </More>
              </div>
            ))}
          </div>
        </Card>
        {mine && mine.access.level !== "locked" ? (
          <ButtonLink href="/start">Go to your home page</ButtonLink>
        ) : (
          <Card title="See how this changes every day">
            <p>
              The {plans.trialDays}-day free trial checks {plan("trial").prompts} questions a day on ChatGPT, Gemini, Google AI Overviews and Google AI Mode, and once on Perplexity. Every working
              feature is included.
            </p>
            <p className="mb-4 mt-3">{trialTerms(q.currency === "gbp" ? "gbp" : "usd")}</p>
            <ButtonLink variant="volt" href={mine ? `/o/${mine.organisationId}/billing?plan=${q.plan ?? "starter"}` : `/signup?plan=starter&snapshot=${token}`}>
              Start {plans.trialDays}-day free trial
            </ButtonLink>
          </Card>
        )}
      </Stack>
    </Simple>
  );
}
