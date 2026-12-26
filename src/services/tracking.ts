import { accessFor, canTrack, type SubscriptionState } from "@/lib/access";
import { CORE_ENGINES, type CreditAction, creditCost, ENGINES, engine as engineInfo, LIVE_ENGINES, plans } from "@/lib/config";
import { asService, db, json, lock, type Row } from "@/lib/db";
import { notConnected, quotaReached, UserError } from "@/lib/errors";
import { pool } from "@/lib/http";
import { log } from "@/lib/log";
import { type Answer, type AnswerRequest, engineReady, providerById, providerFor, type Queue, type Submitted } from "@/providers/answers";
import { analyseRuns, rollup, targetsOf } from "./analysis";
import { assertCanTrack, type Ctx, systemContext, write } from "./context";
import { alertOnce, refundCredits, spendCredits } from "./quota";

const MAX_ATTEMPTS = 3;

/** Workspaces with a live plan, and how much each may track. Anyone over their limit after a downgrade keeps their oldest prompts. */
async function entitled(projectId?: string): Promise<Row[]> {
  const rows = await db()`select o.id, row_to_json(s) as subscription from organisations o join subscriptions s on s.organisation_id = o.id
    where not o.is_demo ${projectId ? db()`and o.id = (select organisation_id from projects where id = ${projectId})` : db()``}`;
  return rows.flatMap((r) => {
    const a = accessFor(r.subscription as SubscriptionState);
    return canTrack(a) ? [{ organisation_id: r.id, prompts: a.plan.prompts, countries: a.plan.countries, projects: a.plan.projects, trial: a.planId === "trial" }] : [];
  });
}

/** Every project whose workspace has a live plan. */
export async function liveProjects(): Promise<string[]> {
  const ent = await entitled();
  return ent.length ? (await db()`select id from projects where archived_at is null and organisation_id = any(${ent.map((e) => e.organisation_id)}::uuid[]) order by created_at`).map((r) => r.id) : [];
}

/** Creates today's runs. Safe to call as often as you like: a prompt, engine, day and slot can exist only once. */
export async function scheduleRuns(day: string, projectId?: string): Promise<number> {
  const ent = await entitled(projectId);
  if (!ent.length) return 0;
  const core = CORE_ENGINES.filter((e) => engineReady(e.id)).map((e) => e.id);
  const weekly = LIVE_ENGINES.filter((e) => e.scheduled === "weekly" && engineReady(e.id)).map((e) => e.id);
  const made = await db()`
    with ent as (select * from jsonb_to_recordset(${json(db(), ent)}) as x(organisation_id uuid, prompts int, countries int, projects int, trial boolean)),
    proj as (select p.id, p.organisation_id, p.engines, e.prompts, e.countries, e.projects, e.trial, row_number() over (partition by p.organisation_id order by p.created_at, p.id) as n
      from projects p join ent e using (organisation_id) where p.archived_at is null and (p.pitch_ends_on is null or p.pitch_ends_on >= ${day}::date)),
    q as (select pr.*, j.engines as project_engines, j.prompts as max_prompts, j.countries as max_countries, j.trial,
        row_number() over (partition by pr.organisation_id order by pr.created_at, pr.id) as n,
        min(pr.created_at) over (partition by pr.organisation_id, pr.country) as country_since
      from prompts pr join proj j on j.id = pr.project_id and j.n <= j.projects where pr.status = 'active'),
    ranked as (select q.*, dense_rank() over (partition by organisation_id order by country_since, country) as country_rank from q),
    todo as (select r.*, e.engine from ranked r cross join unnest(${[...core, ...weekly]}::text[]) as e(engine)
      where r.n <= r.max_prompts and (r.max_countries is null or r.country_rank <= r.max_countries)
        and e.engine = any(r.project_engines) and (r.engines is null or e.engine = any(r.engines))
        and case when e.engine = any(${weekly}::text[])
          then not exists (select 1 from runs x where x.prompt_id = r.id and x.engine = e.engine and x.slot = 'scheduled' and x.status <> 'failed' and (r.trial or x.run_on > ${day}::date - 7))
          else r.frequency = 'daily' or extract(isodow from ${day}::date) = extract(isodow from r.created_at) end)
    insert into runs (organisation_id, project_id, prompt_id, engine, run_on, share_key, private)
    select organisation_id, project_id, id, engine, ${day}::date,
      encode(sha256(convert_to(concat_ws('|', engine, country, coalesce(city, ''), language, lower(text), ${day}::text, case when p.private then project_id::text end, persona_id::text), 'UTF8')), 'hex'), p.private
    from todo cross join lateral (select persona_id is not null or segment_id is not null or origin in ('crm','tickets','reviews','transcripts','site_search') as private) p
    on conflict (prompt_id, engine, run_on, slot) do nothing returning id`;
  return made.length + (await scheduleOptional(day, ent, projectId));
}

/** Claude, Grok and other extra engines run weekly for prompts that ask for them by name, and use action credits. */
async function scheduleOptional(day: string, ent: Row[], projectId?: string): Promise<number> {
  const extra = LIVE_ENGINES.filter((e) => !e.core && !e.scheduled && engineReady(e.id)).map((e) => e.id);
  if (!extra.length) return 0;
  const rows =
    await db()`select pr.id, pr.project_id, pr.organisation_id, e.engine from prompts pr join projects p on p.id = pr.project_id and p.archived_at is null and (p.pitch_ends_on is null or p.pitch_ends_on >= ${day}::date)
    cross join unnest(pr.engines) as e(engine)
    where pr.status = 'active' and e.engine = any(${extra}) and pr.organisation_id = any(${ent.map((e) => e.organisation_id)}::uuid[]) ${projectId ? db()`and pr.project_id = ${projectId}` : db()``}
      and not exists (select 1 from runs x where x.prompt_id = pr.id and x.engine = e.engine and x.slot = 'scheduled' and x.run_on > ${day}::date - 7)
    order by pr.created_at`;
  let made = 0;
  for (const r of rows) {
    try {
      await spendCredits(await systemContext(r.project_id), engineInfo(r.engine).creditAction as CreditAction, 1, `scheduled:${r.id}:${r.engine}:${day}`);
    } catch (e) {
      if (e instanceof UserError) continue; // out of credits: core tracking carries on
      throw e;
    }
    await db()`insert into runs (organisation_id, project_id, prompt_id, engine, run_on, share_key, private) values (${r.organisation_id}, ${r.project_id}, ${r.id}, ${r.engine}, ${day}, ${`${r.id}:${r.engine}:${day}`}, true) on conflict do nothing`;
    made++;
  }
  return made;
}

type RunRow = Row & { id: string; engine: string; queue: Queue; attempts: number };
const WITH_PROMPT = () => db()`r.*, p.text as prompt_text, p.country, p.city, p.language, coalesce(s.voice, s.description) as persona`;
export const requestOf = (r: Row): AnswerRequest => ({
  engine: r.engine,
  prompt: r.persona ? `${String(r.persona).replace(/\s*[.]?\s*$/, ".")} ${r.prompt_text}` : r.prompt_text,
  country: r.country,
  city: r.city,
  language: r.language,
  tag: r.id,
});

/** Books the expected cost of a batch. Returns false when the kill switch or the daily cap says stop. */
async function book(runs: RunRow[]): Promise<boolean> {
  const rows = runs.map((r) => ({
    organisation_id: r.organisation_id,
    project_id: r.project_id,
    feature: "tracking",
    provider: providerFor(r.engine)?.id ?? engineInfo(r.engine).route,
    engine: r.engine,
    kind: r.slot === "scheduled" ? "scheduled" : "extra",
    cost_usd: providerFor(r.engine)?.estimateCost(r.engine, r.queue) ?? 0,
    estimated: true,
    reference: r.id,
  }));
  return asService(async (tx) => {
    await lock(tx, "spend:global");
    const [s] = await tx`select (select value from platform_flags where key = 'kill_switch') as kill,
      coalesce((select (value #>> '{}')::numeric from platform_flags where key = 'daily_cap_usd'), ${plans.globalDailySpendCapUsd}) as cap,
      (select coalesce(sum(cost_usd), 0) from cost_ledger where created_at >= date_trunc('day', now())) as today`;
    if (s.kill === true) return false;
    if (Number(s.today) + rows.reduce((n, r) => n + r.cost_usd, 0) > Number(s.cap)) {
      await alertOnce(tx, `global-cap:${new Date().toISOString().slice(0, 10)}`, `The daily spend cap of $${s.cap} has been reached. Outside calls have stopped until midnight UTC.`);
      return false;
    }
    await tx`insert into cost_ledger ${tx(rows)}`;
    return true;
  });
}
const settle = (runId: string, costUsd: number) => db()`update cost_ledger set cost_usd = ${costUsd}, estimated = false where reference = ${runId} and estimated`;

/** Sends waiting runs to their engines. One request per identical question a day, however many workspaces ask it. */
export async function submitRuns(limit = 2000, only?: string[], forMs = 200_000): Promise<{ sent: number; shared: number; blocked: boolean }> {
  // A worker that died between claiming and sending leaves runs with no task ID.
  await db()`update runs set status = 'queued' where status = 'submitted' and provider_task_id is null and submitted_at < now() - interval '10 minutes'`;
  const ready = await db()`update runs r set status = 'done', raw_answer_id = a.id, finished_at = now() from raw_answers a
    where r.status = 'queued' and a.share_key = r.share_key and a.answered_on = r.run_on returning r.*`;
  if (ready.length) await analyseRuns(ready);

  const claimed = (await db()`with c as (
      select id from (select distinct on (share_key) id, created_at from runs r where status = 'queued' ${only ? db()`and id = any(${only}::uuid[])` : db()``}
        and not exists (select 1 from runs x where x.share_key = r.share_key and x.status = 'submitted') order by share_key, created_at) d
      order by created_at limit ${limit}),
    u as (update runs set status = 'submitted', submitted_at = now(), attempts = attempts + 1 where id in (select id from c) and status = 'queued' returning *)
    select ${WITH_PROMPT()} from u r join prompts p on p.id = r.prompt_id left join personas s on s.id = p.persona_id`) as unknown as RunRow[];
  if (!claimed.length) return { sent: 0, shared: ready.length, blocked: false };
  if (!(await book(claimed))) {
    await db()`update runs set status = 'queued', attempts = attempts - 1 where id = any(${claimed.map((r) => r.id)}::uuid[])`;
    return { sent: 0, shared: ready.length, blocked: true };
  }
  const stopAt = Date.now() + forMs;
  const groups = new Map<string, RunRow[]>();
  for (const r of claimed) {
    const key = `${providerFor(r.engine)?.id ?? engineInfo(r.engine).route}|${r.queue}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  await Promise.all(
    [...groups.values()].map(async (runs) => {
      const provider = providerFor(runs[0].engine);
      const byId = new Map(runs.map((r) => [r.id, r]));
      // Small batches, so finished answers are saved as they arrive.
      const size = runs[0].queue === "live" || engineInfo(runs[0].engine).surface === "API" ? 12 : provider?.id === "brightdata" ? 100 : 500;
      for (let i = 0; i < runs.length; i += size) {
        if (Date.now() > stopAt) return putBack(runs.slice(i));
        const batch = runs.slice(i, i + size);
        const results: Submitted[] = provider
          ? await provider.submit(batch.map(requestOf), batch[0].queue)
          : batch.map((r) => ({ tag: r.id, costUsd: 0, error: "No provider for this engine", retry: false }));
        await pool(results, 8, async (s) => {
          const run = byId.get(s.tag) as RunRow;
          await settle(run.id, s.costUsd);
          if ("taskId" in s) await db()`update runs set provider = ${provider?.id ?? null}, provider_task_id = ${s.taskId} where id = ${run.id}`;
          else if ("answer" in s) await saveAnswer(run, s.answer);
          else await failRun(run, s.error, s.retry);
        });
      }
    }),
  );
  return { sent: claimed.length, shared: ready.length, blocked: false };
}

/** Out of time: the rest wait for the next round, and the money booked for them is freed. */
async function putBack(runs: RunRow[]): Promise<void> {
  const ids = runs.map((r) => r.id);
  await db()`delete from cost_ledger where reference = any(${ids}) and estimated and feature = 'tracking'`;
  await db()`update runs set status = 'queued', attempts = attempts - 1, submitted_at = null where id = any(${ids}::uuid[]) and status = 'submitted' and provider_task_id is null`;
}

/** Collects finished answers from the standard queue. Stops picking up new ones after four minutes, inside the host's five-minute limit; the next poll carries on. */
export async function pollRuns(limit = 3000, forMs = 240_000): Promise<{ done: number; waiting: number; failed: number }> {
  const runs = (await db()`select ${WITH_PROMPT()} from runs r join prompts p on p.id = r.prompt_id left join personas s on s.id = p.persona_id
    where r.status = 'submitted' and r.provider_task_id is not null order by r.submitted_at limit ${limit}`) as unknown as RunRow[];
  const n = { done: 0, waiting: 0, failed: 0 };
  // Totals are rebuilt once for a thousand answers, not once for each answer. The nightly tidy-up counts yesterday again, in case a round stopped half way.
  let saved: Row[] = [];
  const count = async () => {
    const part = saved;
    saved = [];
    await rollup(targetsOf(part));
  };
  const stopAt = Date.now() + forMs;
  await pool(runs, 25, async (run) => {
    if (Date.now() > stopAt) return void n.waiting++;
    try {
      const p = await (providerById(run.provider) ?? providerFor(run.engine))?.poll(run.engine, run.provider_task_id, requestOf(run));
      if (p?.state === "done") {
        saved.push(...(await saveAnswer(run, p.answer, false)));
        n.done++;
        if (saved.length >= 1000) await count();
      } else if (p?.state === "failed") {
        await failRun(run, p.error, p.retry);
        n.failed++;
      } else if (Date.now() - new Date(run.submitted_at).getTime() > 24 * 3_600_000) {
        await failRun(run, "No answer after 24 hours", false);
        n.failed++;
      } else n.waiting++;
    } catch (e) {
      // A network fault while collecting costs nothing. The next poll tries again.
      n.waiting++;
      log("warn", "poll.failed", { reason: (e as Error).message });
    }
  });
  await count();
  return n;
}

async function failRun(run: RunRow, error: string, retry: boolean): Promise<void> {
  if (retry && run.attempts < MAX_ATTEMPTS) {
    await db()`update runs set status = 'queued', provider_task_id = null, error = ${error.slice(0, 300)} where id = ${run.id}`;
    return;
  }
  const failed = await db()`update runs set status = 'failed', error = ${error.slice(0, 300)}, finished_at = now() where share_key = ${run.share_key} and status in ('queued','submitted') returning *`;
  await analyseRuns(failed); // so the failure rate is counted
  for (const r of failed) {
    const [paidFor] = await db()`select id from credit_ledger where reference = ${`demand:${r.id}`}`;
    if (paidFor) await refundCredits(await systemContext(r.project_id), paidFor.id);
  }
}

/** Stores an answer once and hands it to every workspace that asked the same question that day. */
async function saveAnswer(run: RunRow, a: Answer, count = true): Promise<Row[]> {
  const done = await asService(async (tx) => {
    await lock(tx, `answer:${run.share_key}`);
    const [old] = await tx`select id from raw_answers where share_key = ${run.share_key} and answered_on = ${run.run_on}`;
    const [raw] = old
      ? [old]
      : await tx`insert into raw_answers ${tx({
          answered_on: run.run_on,
          share_key: run.share_key,
          engine: a.engine,
          surface: a.surface,
          model: a.model,
          country: a.country,
          language: a.language,
          answered_at: a.answeredAt,
          text: a.text,
          markdown: a.markdown,
          citations: json(tx, a.citations),
          fanout: json(tx, a.fanout),
          products: json(tx, a.products),
          ads: json(tx, a.ads),
          places: json(tx, a.places),
          threads: json(tx, a.threads ?? []),
          features: a.features,
          has_answer: a.hasAnswer,
          payload_ref: run.provider_task_id ?? null,
          private: run.private,
        } as never)} returning id`;
    return tx`update runs set status = 'done', raw_answer_id = ${raw.id}, finished_at = now(), error = null where share_key = ${run.share_key} and status in ('queued','submitted') returning *`;
  });
  await analyseRuns(done, count);
  return done;
}

/** Checks prompts right now, on the live queue, for action credits. */
export async function checkNow(ctx: Ctx, promptIds: string[], engines: string[]): Promise<string[]> {
  assertCanTrack(ctx);
  const usable = engines.filter((e) => ENGINES.some((x) => x.id === e && x.status === "live"));
  const missing = usable.find((e) => !engineReady(e));
  if (missing) throw notConnected(engineInfo(missing).name);
  if (!promptIds.length || !usable.length) throw new UserError("Choose at least one prompt and one engine.");
  if (promptIds.length * usable.length > 100) throw new UserError("You can check up to 100 answers at a time.");
  const prompts = await write(ctx, (tx) => tx`select id from prompts where project_id = ${ctx.projectId} and id = any(${promptIds}::uuid[]) and status <> 'archived'`);
  const [busy] = await db()`select count(*) as n from runs where project_id = ${ctx.projectId} and slot <> 'scheduled' and status in ('queued','submitted')`;
  if (Number(busy.n) > 100) throw new UserError("Your last checks are still running. Try again in a minute.", 429);
  const cost = usable.reduce((n, e) => n + (providerFor(e)?.estimateCost(e, "live") ?? 0), 0) * prompts.length;
  const [{ spent }] = await db()`select coalesce(sum(cost_usd), 0) as spent from cost_ledger where organisation_id = ${ctx.organisationId} and created_at >= ${ctx.access.periodStart}::date`;
  if (Number(spent) + cost > ctx.access.plan.costCapUsd) throw quotaReached("Paid extras are paused for this workspace for now. Scheduled tracking carries on.");
  const credits = usable.reduce((n, e) => n + creditCost(engineInfo(e).creditAction as CreditAction), 0) * prompts.length;
  const slot = `now:${Date.now().toString(36)}`;
  const ids: string[] = [];
  const [{ used }] = await db()`select coalesce(sum(credits), 0) as used from credit_ledger where organisation_id = ${ctx.organisationId} and period = ${ctx.access.periodStart}`;
  if (Number(used) + credits > ctx.access.plan.credits) throw quotaReached(`This needs ${credits} action credits and you have ${Math.max(0, ctx.access.plan.credits - Number(used))} left this month.`);
  for (const p of prompts)
    for (const e of usable) {
      const [r] = await db()`insert into runs (organisation_id, project_id, prompt_id, engine, run_on, slot, queue, share_key, private, status)
        values (${ctx.organisationId}, ${ctx.projectId}, ${p.id}, ${e}, current_date, ${slot}, 'live', gen_random_uuid()::text, true, 'skipped') returning id`;
      await spendCredits(ctx, engineInfo(e).creditAction as CreditAction, 1, `demand:${r.id}`);
      ids.push(r.id);
    }
  await db()`update runs set status = 'queued' where id = any(${ids}::uuid[])`;
  return ids;
}

/** The first look during set-up: a few answers on the live queue, so there is something to see within a minute. */
export async function firstLook(projectId: string): Promise<string[]> {
  const rows = await db()`update runs set queue = 'live' where id in (
      select r.id from runs r where r.project_id = ${projectId} and r.status = 'queued' and r.slot = 'scheduled' and r.engine in ('chatgpt','ai_mode')
        and not exists (select 1 from runs x where x.project_id = ${projectId} and x.status = 'done')
      order by (select created_at from prompts where id = r.prompt_id), r.prompt_id, r.engine limit 4) returning id`;
  return rows.map((r) => r.id);
}
