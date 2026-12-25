import type { Metadata } from "next";
import type { ReactNode } from "react";
import { correction, decide, deleteChange, findOutreach, newChange, newTask, refreshActions, saveOutreach, saveTask, setTask, toTrello } from "@/app/actions/act";
import { link, range } from "@/components/data";
import { ActionForm, Copy, Submit } from "@/components/form";
import { PromptPicker } from "@/components/prompt-picker";
import { Badge, ButtonLink, Card, cx, EmptyState, EvidenceTag, Field, Grid, Input, More, Notice, PageHeader, Select, Stack, Tabs, Textarea, TextLink, type Tone } from "@/components/ui";
import type { Row } from "@/lib/db";
import { ago, date, isoDay, money, percent, plural, shortDate } from "@/lib/format";
import { CORRECTION_STATUS, corrections } from "@/services/accuracy";
import { requireProject } from "@/services/auth";
import { promptsToWriteFor } from "@/services/content";
import type { Ctx } from "@/services/context";
import { currencyOf } from "@/services/integrations";
import { changes, type Lift, type Prediction } from "@/services/lift";
import { OUTREACH_STATUS, outreach } from "@/services/outreach";
import { places } from "@/services/publish";
import { AREAS, type Area, type Evidence, recommendations } from "@/services/recommend";
import { owners, TASK_STATUS, tasks } from "@/services/tasks";

export const metadata: Metadata = { title: "Actions" };
export const maxDuration = 120;
const VIEWS = [
  ["", "What to do next"],
  ["tasks", "Tasks"],
  ["wrong", "Wrong claims"],
  ["outreach", "Outreach"],
  ["changes", "Did it work?"],
] as const;
type Props = { ctx: Ctx; can: boolean; base: string; q: Record<string, string> };

export default async function Actions({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { projectId } = await params;
  const [{ ctx }, q] = await Promise.all([requireProject(projectId), searchParams]);
  const view = VIEWS.some(([k]) => k === q.view) ? q.view : "";
  const p: Props = { ctx, q, base: `/p/${projectId}`, can: ["owner", "admin", "editor"].includes(ctx.role) && ctx.access.level !== "read_only" };
  return (
    <>
      <PageHeader title="Actions" intro="The jobs most likely to get you named, linked to and bought from. Each one shows why it is on the list." />
      <Tabs label="Actions views" current={view} items={VIEWS.map(([key, label]) => ({ key, label, href: link(`${p.base}/actions`, { view: key }) }))} />
      {view === "tasks" ? <Tasks {...p} /> : view === "wrong" ? <Wrong {...p} /> : view === "outreach" ? <Outreach {...p} /> : view === "changes" ? <Changes {...p} /> : <Next {...p} />}
    </>
  );
}
const Small = ({ children, tone }: { children: ReactNode; tone?: Tone }) => <Badge tone={tone}>{children}</Badge>;
const level = (n: number) => (n >= 0.66 ? "High" : n >= 0.33 ? "Medium" : "Low");
const EFFORT: Record<string, string> = { low: "Under an hour", medium: "Half a day", high: "A day or more" };

// ---------- what to do next ----------
async function Next({ ctx, can, base, q }: Props) {
  const status = q.show === "dismissed" ? "dismissed" : q.show === "done" ? "done" : "open";
  const [list, currency] = await Promise.all([recommendations(ctx, status), currencyOf(ctx.projectId)]);
  const area = q.area && q.area in AREAS ? (q.area as Area) : null;
  const shown = area ? list.filter((r) => r.area === area) : list;
  const here = (extra: Record<string, string | null>) => link(`${base}/actions`, { area: q.area, show: q.show }, extra);
  return (
    <Stack>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <nav aria-label="Area" className="flex flex-wrap gap-2">
          {[["", "Everything"], ...Object.entries(AREAS)].map(([k, label]) => {
            const n = k ? list.filter((r) => r.area === k).length : list.length;
            return k && !n ? null : (
              <TextLink
                key={k}
                href={here({ area: k || null })}
                aria-current={(area ?? "") === k ? "page" : undefined}
                className={cx("rounded-full border px-3 py-1 text-sm no-underline", (area ?? "") === k ? "border-link font-medium" : "border-line text-text")}
              >
                {label} ({n})
              </TextLink>
            );
          })}
        </nav>
        {can && (
          <ActionForm action={refreshActions.bind(null, ctx.projectId)}>
            <Submit variant="secondary" small>
              Refresh the list
            </Submit>
          </ActionForm>
        )}
      </div>
      {!shown.length && (
        <EmptyState title={status === "open" ? "Nothing to do yet" : "Nothing here"} action={status === "open" && can ? <ButtonLink href={`${base}/site`}>Check your website</ButtonLink> : undefined}>
          {status === "open"
            ? "Ideas appear once we have a few days of answers. A website check adds more straight away. The list refreshes every morning."
            : "Jobs you finish or dismiss are listed here."}
        </EmptyState>
      )}
      <ol className="space-y-4">
        {shown.slice(0, 40).map((r, i) => {
          const e = r.evidence as Evidence;
          return (
            <li key={r.id}>
              <Card
                title={
                  <>
                    <span className="mr-2 text-muted">{i + 1}.</span>
                    {r.title}
                  </>
                }
                action={<Small tone={r.area === "accuracy" ? "warn" : "beam"}>{AREAS[r.area as Area]}</Small>}
              >
                <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
                  <div className="space-y-3">
                    <p>{r.why}</p>
                    <p>
                      <strong>What to do:</strong> {r.how}
                    </p>
                    <More summary={`See what this is based on (${e.items.length})`}>
                      <ul className="space-y-1 text-sm">
                        {e.items.map((x) => (
                          <li key={x.value} className="break-words">
                            <span className="text-muted">{x.label}:</span> {x.href ? <TextLink href={x.href}>{x.value}</TextLink> : x.value}
                          </li>
                        ))}
                      </ul>
                    </More>
                  </div>
                  <dl className="grid grid-cols-2 content-start gap-x-4 gap-y-2 text-sm">
                    <dt className="text-muted">Likely effect</dt>
                    <dd>{level(Number(r.impact))}</dd>
                    <dt className="text-muted">How sure we are</dt>
                    <dd>{level(Number(r.confidence))}</dd>
                    <dt className="text-muted">Work</dt>
                    <dd>{EFFORT[r.effort]}</dd>
                    {r.value_high !== null && Number(r.value_high) >= 1 && (
                      <>
                        <dt className="text-muted">Could be worth</dt>
                        <dd>
                          {money(Number(r.value_low), currency)} to {money(Number(r.value_high), currency)} a month <EvidenceTag kind="Estimated" />
                        </dd>
                      </>
                    )}
                  </dl>
                </div>
                {can && (
                  <ActionForm action={decide.bind(null, ctx.projectId, r.id)} className="mt-4">
                    <input type="hidden" name="title" value={r.title} />
                    <input type="hidden" name="detail" value={`${r.why}\n\n${r.how}`} />
                    <div className="flex flex-wrap gap-2">
                      {status === "open" ? (
                        <>
                          <Submit small name="do" value="task">
                            Add to my tasks
                          </Submit>
                          {r.link && (
                            <ButtonLink small variant="secondary" href={r.link}>
                              {r.area === "content" ? "Start writing" : "Open"}
                            </ButtonLink>
                          )}
                          <Submit small variant="quiet" name="do" value="dismiss">
                            Not for us
                          </Submit>
                        </>
                      ) : (
                        <Submit small variant="secondary" name="do" value="open">
                          Put it back
                        </Submit>
                      )}
                    </div>
                  </ActionForm>
                )}
              </Card>
            </li>
          );
        })}
      </ol>
      <p className="text-sm text-muted">
        The order is likely effect × how sure we are ÷ work. We leave out products that are out of stock or sell at a loss.{" "}
        <TextLink href={here({ show: status === "open" ? "dismissed" : null, area: null })}>{status === "open" ? "See dismissed jobs" : "Back to open jobs"}</TextLink>
      </p>
    </Stack>
  );
}

// ---------- tasks ----------
async function Tasks({ ctx, can, q }: Props) {
  const [list, people, boards] = await Promise.all([tasks(ctx), owners(ctx), places(ctx, "tasks")]);
  const who = [{ value: "", label: "Nobody yet" }, ...people.map((p) => ({ value: p.id as string, label: p.name as string }))];
  return (
    <Stack>
      {can && (
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <More summary="Add a task">
              <Card>
                <ActionForm action={newTask.bind(null, ctx.projectId)} resetOnOk className="space-y-4">
                  <Field label="What needs doing?" name="title">
                    <Input name="title" required maxLength={200} defaultValue={q.title} />
                  </Field>
                  <Field label="Notes" name="detail">
                    <Textarea name="detail" rows={3} />
                  </Field>
                  <Grid>
                    <Field label="Who" name="owner">
                      <Select name="owner" options={who} />
                    </Field>
                    <Field label="Due" name="due">
                      <Input name="due" type="date" />
                    </Field>
                  </Grid>
                  <Submit>Add task</Submit>
                </ActionForm>
              </Card>
            </More>
          </div>
          {boards.some((b) => b.ready) ? (
            <ActionForm action={toTrello.bind(null, ctx.projectId)}>
              <Submit variant="secondary" small>
                Send new tasks to Trello
              </Submit>
            </ActionForm>
          ) : (
            <p className="text-sm text-muted">
              <TextLink href={`/p/${ctx.projectId}/settings/integrations#trello`}>Connect Trello</TextLink> to copy tasks there
            </p>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {(Object.entries(TASK_STATUS) as [string, string][]).map(([status, label]) => {
          const mine = list.filter((t) => t.status === status);
          return (
            <section key={status} aria-labelledby={`col-${status}`} className="rounded-card bg-sunk p-3">
              <h2 id={`col-${status}`} className="mb-3 px-1 text-lg">
                {label} <span className="text-muted">({mine.length})</span>
              </h2>
              <ul className="space-y-3">
                {mine.map((t) => (
                  <li key={t.id} className="rounded-control border border-line bg-card p-3">
                    <h3 className="font-medium">{t.title}</h3>
                    <p className="mt-1 text-sm text-muted">
                      {t.owner ?? "Nobody yet"}
                      {t.due_on && status !== "done" && (
                        <span className={t.due_on < isoDay() ? "font-medium text-bad" : ""}> · {t.due_on < isoDay() ? `was due ${shortDate(t.due_on)}` : `due ${shortDate(t.due_on)}`}</span>
                      )}
                      {t.completed_at && ` · finished ${ago(t.completed_at)}${t.done_by ? ` by ${t.done_by}` : ""}`}
                    </p>
                    {t.proof && (
                      <p className="mt-2 whitespace-pre-line break-words text-sm">
                        Proof:{" "}
                        {/^https?:\/\/\S+$/.test(t.proof) ? (
                          <a href={t.proof} rel="noopener noreferrer nofollow" className="text-link underline">
                            {t.proof}
                          </a>
                        ) : (
                          t.proof
                        )}
                      </p>
                    )}
                    {t.trello_url && (
                      <a href={t.trello_url} className="mt-2 block text-sm text-link underline">
                        Open in Trello
                      </a>
                    )}
                    {status === "done" && t.prompts?.length > 0 && (
                      <p className="mt-2 text-sm">
                        <TextLink href={link(`/p/${ctx.projectId}/actions`, { view: "changes", title: t.title, prompts: t.prompts.slice(0, 20).join(",") })}>Test whether it worked</TextLink>
                      </p>
                    )}
                    {can && (
                      <More summary={status === "done" ? "Change" : "Update"}>
                        <Stack>
                          <ActionForm action={setTask.bind(null, ctx.projectId, t.id)} className="space-y-3">
                            {status !== "done" && (
                              <Field label={t.issue_id ? "Note (we read the page again to check)" : "Proof it is done"} name={`proof-${t.id}`} hint="A link or a short note.">
                                <Input name="proof" id={`proof-${t.id}`} maxLength={1000} />
                              </Field>
                            )}
                            <div className="flex flex-wrap gap-2">
                              {status !== "done" && (
                                <Submit small name="status" value="done">
                                  Mark as done
                                </Submit>
                              )}
                              {status !== "doing" && (
                                <Submit small variant="secondary" name="status" value="doing">
                                  {status === "done" ? "Open again" : "Start"}
                                </Submit>
                              )}
                              <Submit small variant="quiet" name="status" value="delete" confirm="Delete this task?">
                                Delete
                              </Submit>
                            </div>
                          </ActionForm>
                          {status !== "done" && (
                            <ActionForm action={saveTask.bind(null, ctx.projectId, t.id)} className="space-y-3 border-t border-line pt-3">
                              <Field label="Task" name={`title-${t.id}`}>
                                <Input name="title" id={`title-${t.id}`} defaultValue={t.title} required />
                              </Field>
                              <Field label="Notes" name={`detail-${t.id}`}>
                                <Textarea name="detail" id={`detail-${t.id}`} rows={4} defaultValue={t.detail ?? ""} />
                              </Field>
                              <Field label="Who" name={`owner-${t.id}`}>
                                <Select name="owner" id={`owner-${t.id}`} options={who} defaultValue={t.owner_id ?? ""} />
                              </Field>
                              <Field label="Due" name={`due-${t.id}`}>
                                <Input name="due" id={`due-${t.id}`} type="date" defaultValue={t.due_on ?? ""} />
                              </Field>
                              <Submit small variant="secondary">
                                Save
                              </Submit>
                            </ActionForm>
                          )}
                        </Stack>
                      </More>
                    )}
                  </li>
                ))}
                {!mine.length && <li className="px-1 text-sm text-muted">{status === "todo" ? "Add a job from “What to do next”." : "Nothing here yet."}</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </Stack>
  );
}

// ---------- wrong claims ----------
const SEVERITY: Record<string, Tone> = { high: "bad", medium: "warn", low: "neutral" };
async function Wrong({ ctx, can, base }: Props) {
  const list = await corrections(ctx);
  const open = list.filter((c) => !["resolved", "dismissed"].includes(c.status));
  const shut = list.filter((c) => ["resolved", "dismissed"].includes(c.status));
  return (
    <Stack>
      {!list.length && (
        <EmptyState title="No wrong claims found" action={<ButtonLink href={`${base}/settings/facts`}>Add your facts</ButtonLink>}>
          We compare what AI says about you with your fact sheet. The more facts you add, such as prices, opening hours and what you sell, the more we can catch.
        </EmptyState>
      )}
      {open.map((c) => (
        <Card
          key={c.id}
          id={`c-${c.id}`}
          title={`AI says your ${c.subject} “${c.wrong_claim}”`}
          note={`First seen ${date(c.first_seen)}, last seen ${date(c.last_seen)}, in ${plural(c.answers, "answer")} over 4 weeks`}
          action={
            <span className="flex gap-2">
              <Small tone={SEVERITY[c.severity]}>{{ high: "Serious", medium: "Moderate", low: "Minor" }[c.severity as "low"]}</Small>
              <Small>{CORRECTION_STATUS[c.status as "open"]}</Small>
            </span>
          }
        >
          <Stack>
            <p>
              <strong>The truth:</strong> {c.correct_value}
            </p>
            {c.source_url ? (
              <p className="break-words">
                <strong>{c.source_confirmed ? "We found it here:" : "Most likely source:"}</strong>{" "}
                <a href={c.source_url} rel="noopener noreferrer nofollow" className="text-link underline">
                  {c.source_url}
                </a>
                {c.source_quote && <span className="mt-1 block border-l-2 border-line pl-3 text-muted">“{c.source_quote}”</span>}
                {!c.source_confirmed && <span className="block text-sm text-muted">AI links to this page most often in the answers with the mistake. We did not find the wrong detail on it.</span>}
              </p>
            ) : (
              <p className="text-muted">These answers gave no links, so we cannot tell where it came from.</p>
            )}
            <More summary="See the answers">
              <ul className="space-y-2 text-sm">
                {(c.examples ?? []).map((x: Row) => (
                  <li key={x.answer}>
                    <TextLink href={`${base}/answers/${x.answer}`}>{shortDate(x.day)}</TextLink>: “{x.quote}”
                  </li>
                ))}
              </ul>
            </More>
            {can && (
              <ActionForm action={correction.bind(null, ctx.projectId, c.id)} className="space-y-3">
                {c.draft && (
                  <>
                    <Field label={c.own_source || !c.source_url ? "Words for your own site" : "Message to the website"} name={`draft-${c.id}`} hint="Written by AI. Check it before you use it.">
                      <Textarea name="draft" id={`draft-${c.id}`} rows={7} defaultValue={c.draft} />
                    </Field>
                    <Copy text={c.draft} label="Copy the text" />
                  </>
                )}
                <div className="flex flex-wrap gap-2">
                  {!c.draft && (
                    <Submit small name="do" value="draft" pending="Writing…">
                      Write the fix (2 credits)
                    </Submit>
                  )}
                  {c.status === "open" && (
                    <Submit small variant="secondary" name="do" value="sent">
                      I have sent it
                    </Submit>
                  )}
                  {c.status !== "waiting" && (
                    <Submit small variant="secondary" name="do" value="waiting">
                      The page is corrected
                    </Submit>
                  )}
                  <Submit small variant="quiet" name="do" value="trace" pending="Reading the pages…">
                    Look for the source again
                  </Submit>
                  <Submit small variant="quiet" name="do" value="dismissed">
                    Dismiss
                  </Submit>
                </div>
              </ActionForm>
            )}
          </Stack>
        </Card>
      ))}
      {shut.length > 0 && (
        <More summary={`Fixed and dismissed (${shut.length})`}>
          <ul className="space-y-2">
            {shut.map((c) => (
              <li key={c.id}>
                <Small tone={c.status === "resolved" ? "good" : "neutral"}>{CORRECTION_STATUS[c.status as "open"]}</Small> {c.subject}: “{c.wrong_claim}”
                {c.resolved_on && `, gone since ${date(c.resolved_on)}`}
              </li>
            ))}
          </ul>
        </More>
      )}
      {list.length > 0 && (
        <p className="text-sm text-muted">We mark a claim as fixed once assistants have stopped saying it for 14 days and we have checked enough newer answers. If it comes back, we open it again.</p>
      )}
    </Stack>
  );
}

// ---------- outreach ----------
async function Outreach({ ctx, can, base }: Props) {
  const list = await outreach(ctx);
  return (
    <Stack>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-muted">Websites that AI links to when it names a competitor and not you. Getting a fair mention there helps people and AI find you.</p>
        {can && (
          <ActionForm action={findOutreach.bind(null, ctx.projectId)}>
            <Submit variant={list.length ? "secondary" : "primary"} small>
              Find websites
            </Submit>
          </ActionForm>
        )}
      </div>
      {!list.length && <EmptyState title="No websites yet">Press “Find websites” to fill this from the last 28 days of answers.</EmptyState>}
      {list.map((o) => (
        <Card key={o.id} title={o.domain} note={o.reason} action={<Small tone={o.status === "won" ? "good" : o.status === "replied" ? "beam" : "neutral"}>{OUTREACH_STATUS[o.status as "won"]}</Small>}>
          <p className="break-words">
            {o.url && (
              <a href={o.url} rel="noopener noreferrer nofollow" className="text-link underline">
                {o.url}
              </a>
            )}{" "}
            <TextLink href={link(`${base}/answers`, { domain: o.domain })} className="text-sm">
              See the answers
            </TextLink>
          </p>
          {can && (
            <More summary={o.pitch ? "Your message and status" : "Write a message or change the status"}>
              <ActionForm action={saveOutreach.bind(null, ctx.projectId, o.id)} className="space-y-4">
                {o.pitch && (
                  <>
                    <Field label="Message" name={`pitch-${o.id}`} hint="Written by AI. Check every fact and add your own words before you send it. We never send it for you.">
                      <Textarea name="pitch" id={`pitch-${o.id}`} rows={9} defaultValue={o.pitch} />
                    </Field>
                    <Copy text={o.pitch} label="Copy the message" />
                  </>
                )}
                <Grid>
                  <Field label="Status" name={`status-${o.id}`}>
                    <Select name="status" id={`status-${o.id}`} defaultValue={o.status} options={Object.entries(OUTREACH_STATUS).map(([value, label]) => ({ value, label }))} />
                  </Field>
                  <Field label="Contact page or form" name={`contact-${o.id}`}>
                    <Input name="contact" id={`contact-${o.id}`} defaultValue={o.contact ?? ""} />
                  </Field>
                </Grid>
                <Field label="Anything to mention?" name={`note-${o.id}`} hint="Used when we write a message.">
                  <Input name="note" id={`note-${o.id}`} maxLength={500} />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Submit small>Save</Submit>
                  <Submit small variant="secondary" name="do" value="pitch" pending="Writing…">
                    {o.pitch ? "Write it again" : "Write a message"} (2 credits)
                  </Submit>
                  <Submit small variant="quiet" name="do" value="delete" confirm={`Take ${o.domain} off the list?`}>
                    Remove
                  </Submit>
                </div>
              </ActionForm>
            </More>
          )}
        </Card>
      ))}
    </Stack>
  );
}

// ---------- did it work? ----------
const points = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(Math.round(v * 100))}`;
const expect_ = (p: Prediction | null) =>
  !p
    ? null
    : p.basis === "none"
      ? `No forecast yet. ${p.why}`
      : p.basis === "past_changes"
        ? `We expected ${points(p.low)} to ${points(p.high)} points, from your last ${p.from} tests.`
        : `We expected up to ${points(p.high)} points, because prompts that link to your site name you more often. That is a best case, not a promise.`;
async function Changes({ ctx, can, q }: Props) {
  const [list, prompts] = await Promise.all([changes(ctx), promptsToWriteFor(ctx)]);
  const chosen = (q.prompts ?? "").split(",").filter(Boolean);
  return (
    <Stack>
      <p className="max-w-2xl text-muted">
        Tell us what you changed and when. We compare the prompts it should help with similar prompts you did not touch, so a general rise in AI mentions is not counted as your win.
      </p>
      {can && (
        <details open={!list.length || Boolean(q.prompts)} className="rounded-card border border-line bg-card p-5 shadow-card">
          <summary className="font-display text-lg font-semibold">Record a change</summary>
          <ActionForm action={newChange.bind(null, ctx.projectId)} className="mt-4 space-y-4">
            <Field label="What did you change?" name="title">
              <Input name="title" required maxLength={200} defaultValue={q.title} placeholder="Rewrote the subscriptions page" />
            </Field>
            <Grid cols={3}>
              <Field label="When?" name="made_on">
                <Input name="made_on" type="date" required defaultValue={isoDay()} max={isoDay()} />
              </Field>
              <Field label="Compare how many days?" name="days" hint="The same number before and after.">
                <Select name="days" defaultValue="14" options={["7", "14", "28", "60"].map((v) => ({ value: v, label: `${v} days` }))} />
              </Field>
              <Field label="Page (optional)" name="url">
                <Input name="url" type="url" placeholder="https://" />
              </Field>
            </Grid>
            <PromptPicker prompts={prompts as never} chosen={chosen} legend="Which prompts should it help?" />
            <Submit>Save and test</Submit>
          </ActionForm>
        </details>
      )}
      {list.map((c) => {
        const r = c.result as Lift | null;
        const over = Boolean(c.measured_at);
        return (
          <Card
            key={c.id}
            title={c.title}
            note={`${date(c.made_on)} · ${plural(c.prompt_ids.length, "prompt")} tested against ${c.control_prompt_ids.length} similar ones · ${over ? "finished" : `runs until ${date(c.ends_on)}`}`}
            action={
              r ? (
                <Small tone={r.verdict === "up" ? "good" : r.verdict === "down" ? "bad" : "neutral"}>
                  {r.verdict === "up" ? "It worked" : r.verdict === "down" ? "It went down" : over ? "No clear change" : "Too early to say"}
                </Small>
              ) : (
                <Small>Collecting answers</Small>
              )
            }
          >
            <Stack>
              {r ? (
                <>
                  <p className="text-lg">
                    <strong>{points(r.lift.value)} points</strong> compared with similar prompts. The true effect is likely between {points(r.lift.low)} and {points(r.lift.high)}.{" "}
                    <EvidenceTag kind="Observed" />
                  </p>
                  <Grid>
                    <p>
                      <span className="block text-sm text-muted">Prompts you worked on</span>
                      {percent(r.before.value)} → {percent(r.after.value)}
                      <span className="block text-sm text-muted">{range(r.after)}</span>
                    </p>
                    <p>
                      <span className="block text-sm text-muted">Similar prompts you did not touch</span>
                      {percent(r.controlBefore.value)} → {percent(r.controlAfter.value)}
                      <span className="block text-sm text-muted">{range(r.controlAfter)}</span>
                    </p>
                  </Grid>
                  {r.modelChange && <Notice tone="warn">An AI model changed during this test. The comparison with similar prompts allows for that, but treat the result with care.</Notice>}
                </>
              ) : (
                <p className="text-muted">
                  {c.control_prompt_ids.length
                    ? "We need answers from before and after the change. Check back in a day or two."
                    : "There are no similar prompts to compare with. Track a few prompts you do not plan to work on, then record the next change."}
                </p>
              )}
              {expect_(c.prediction) && <p className="text-sm text-muted">{expect_(c.prediction)}</p>}
              {can && (
                <ActionForm action={deleteChange.bind(null, ctx.projectId, c.id)}>
                  <Submit small variant="quiet" confirm="Delete this change and its result?">
                    Delete
                  </Submit>
                </ActionForm>
              )}
            </Stack>
          </Card>
        );
      })}
    </Stack>
  );
}
