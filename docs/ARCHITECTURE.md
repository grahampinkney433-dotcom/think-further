# Architecture

## Shape

```
Browser ──► Next.js app (app.alugence.ai) ──► services ──► Postgres (row-level security)
WordPress ─► /api/v1/snapshots (scoped key)       ▲
API / MCP / agent ────────────────────────────────┘
Stripe ────► /api/webhooks/stripe ─► subscriptions ─► access state
Inngest ───► job handlers ─► provider adapters ─► raw answers ─► analysis ─► daily metrics
```

## An answer's path

1. `schedule-runs` (hourly) creates one `runs` row per prompt, engine, country and day. A unique key makes repeats harmless.
2. `submit-runs` groups runs, reuses a raw answer another run already fetched that day, checks the cost caps and posts batches of up to 100 to the standard queue.
3. `poll-runs` (every 5 minutes) collects finished tasks into `raw_answers`, which a trigger makes immutable. Failures are retried twice, then recorded as failed and left out of every denominator.
4. `analyse-answers` finds brands and owned links with rules, then asks the small model only for sentiment, recommendation, claims, attributes and objections. The output is checked against a schema and retried once.
5. `rollup-metrics` rebuilds `daily_metrics` for the day. Everything on a dashboard comes from that table and can be recomputed from the raw answers.

## Tenancy

Every tenant table carries `organisation_id`, and most carry `project_id`. Policies compare them with the set of organisations and projects the session can read, worked out once per query. Four kinds of session exist: user, API key, share link and service. `anon` and `authenticated` (the roles Supabase's Data API uses) have no grants.

## Money

`cost_ledger` gets a row for every outside call. Before spending, `reserveSpend` checks the tenant's monthly cap and the global daily cap under a lock. At 80% it alerts the owner of the service, at 100% it stops paid extras but keeps scheduled tracking inside quota.

## Retention and size

`raw_answers`, `answers`, `mentions`, `citations` and `bot_hits` are partitioned by month. A nightly job creates partitions ahead of time and deletes rows past each plan's retention.

## Assistant, workflows and pages for AI crawlers

One list of operations (`src/services/operations.ts`) serves the REST API, the MCP server and the assistant. An operation that changes something is only ever proposed by the assistant, and runs when a person approves it. Workflows (`src/services/workflows.ts`) store each step's result, so a run can stop for approval and carry on later without repeating or paying for earlier steps.

`src/lib/edge.ts` makes the cleaner copy by removing elements, then compares it with the page people see. `src/services/edge.ts` refuses to deploy a copy that fails and rechecks live ones daily. The Cloudflare Worker falls back to the normal page on any error or delay.

## Main risks

| Risk | What we do |
|---|---|
| A provider changes or removes a surface | Adapters behind one interface, failure rates shown in the app, model changes marked on charts |
| DataForSEO refuses API and MCP use | Those routes already return only our own metrics |
| Costs run over | Caps per tenant and per day, a kill switch, and a CI check on Starter's margin |
| AI answers vary from run to run | Sample size and 95% intervals on every rate, no arrows when intervals overlap |
| Prompt injection from crawled pages and answers | Untrusted text is fenced, outputs are schema-checked, agent tools are read-only without approval |
| The repo is public | Secret scanning, no cost reports, no recordings. Making it private is recommended |
