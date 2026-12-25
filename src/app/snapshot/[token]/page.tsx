import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Refresh } from "@/components/form";
import { Simple } from "@/components/shell";
import { Badge, ButtonLink, Card, EvidenceTag, More, Notice, Stack, Stat, TextLink } from "@/components/ui";
import { engineName } from "@/lib/config";
import { date, plural } from "@/lib/format";
import { currentUser, workspacesOf } from "@/services/auth";
import { SNAPSHOT_ENGINES, type SnapshotResult, snapshotByToken } from "@/services/snapshots";

export const metadata: Metadata = { title: "Your snapshot", robots: { index: false } };
export default async function Snapshot({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string>> }) {
  const { token } = await params;
  const q = await searchParams;
  const s = await snapshotByToken(token);
  if (!s) notFound();
  const user = await currentUser();
  // The full result needs an account. Once a workspace has claimed it, only that workspace sees it.
  const member = user && s.organisation_id ? (await workspacesOf(user.id)).some((w) => w.id === s.organisation_id) : false;
  const full = s.organisation_id ? member : Boolean(user);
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
  const org = q.org ?? s.organisation_id;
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
        {full ? (
          <>
            {r.others.length > 0 && (
              <Card title="Who AI named instead">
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
            <Notice tone="beam" title="See how this changes every day">
              Your free trial tracks 10 questions a day across ChatGPT, Gemini, Google AI Overviews and Google AI Mode.
            </Notice>
            <ButtonLink variant="volt" href={org ? `/o/${org}/billing?plan=${q.plan ?? "starter"}` : `/start?snapshot=${token}`}>
              Start free trial
            </ButtonLink>
          </>
        ) : s.organisation_id ? (
          <Notice title="This snapshot belongs to an account">
            <TextLink href="/login">Log in</TextLink> to see the full result.
          </Notice>
        ) : (
          <Card title="See the full result">
            <p className="mb-4">Create an account to see who AI named instead, every answer in full and the websites it relied on. It is free, and you do not need a card for this part.</p>
            <div className="flex flex-wrap gap-3">
              <ButtonLink variant="volt" href={`/signup?plan=starter&snapshot=${token}`}>
                Create account
              </ButtonLink>
              <ButtonLink variant="secondary" href={`/login?next=${encodeURIComponent(`/snapshot/${token}`)}`}>
                Log in
              </ButtonLink>
            </div>
          </Card>
        )}
      </Stack>
    </Simple>
  );
}
