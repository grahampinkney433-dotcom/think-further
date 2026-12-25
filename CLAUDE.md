# Alugence AI Visibility: working rules

## Repository rules (read first)

1. This is `ai-visibility-app`, an **orphan branch**. It shares no history with the WordPress theme branches.
2. **Never merge this branch into a theme branch, or a theme branch into this one.** App feature branches start from and merge back into `ai-visibility-app` only. Check the base of every pull request.
3. Never change, rebase, rename or delete any other branch, and never change the repo's default branch.
4. The app host deploys `ai-visibility-app`. WP Pusher deploys the theme branch. Keep it that way.
5. **The repo is public.** Every commit is readable by competitors. No secrets, no customer data, no real provider responses with personal data, no measured cost reports. `npm run secrets` runs in the pre-commit hook and in CI. If a secret is ever committed, tell the owner to rotate it at once.
6. CI never gives deployment secrets to pull requests from forks.
7. This branch is proprietary (`LICENSE`). Do not copy theme PHP (GPL) into it.

## Product rules

- An ID in `docs/PARITY.md` is `done` only when it works end to end with real or recorded data and has a passing test. Work that needs an outside key or approval is `blocked`, with the reason.
- Never invent a metric. Every number traces to stored rows and carries **Observed**, **Declared** or **Estimated**.
- Prices, model IDs and limits live in `config/*.json` or environment variables, never in code.
- Read the provider's current docs before changing an integration.
- Scheduled runs always use the **standard queue**. Live mode only for the snapshot and on-demand checks.
- Never copy a competitor's text, UI, logo or proprietary metric name.
- Record decisions in `docs/DECISIONS.md` and phase results in `docs/PROGRESS.md`.
- UK English, plain language, no jargon in the UI.

## Stack

Next.js (App Router), TypeScript strict, Tailwind v4 with `brand/tokens.css`, Postgres with row-level security (Supabase in production), Supabase Auth, Inngest, Stripe, Resend, Vitest, Playwright, Biome.

## Commands

| Command                           | Does                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------- |
| `npm run dev:services`            | Local Postgres, Supabase Auth and the mock provider server                              |
| `npm run dev`                     | The app on port 3000                                                                    |
| `npm run check`                   | Types, lint, brand lint, secret scan, cost check, parity check, unit and database tests |
| `npm run test:e2e`                | Playwright against a production build                                                   |
| `npm run db:migrate` / `db:reset` | Apply migrations / rebuild the local database                                           |
| `npm run db:seed-demo`            | Build the labelled demo workspace                                                       |
| `npm run simulate-costs`          | Recompute the unit-economics table                                                      |
| `npm run jobs -- <name>`          | Run one background job by hand                                                          |

## Conventions

- `src/lib` holds domain logic with no framework imports. `src/lib/metrics.ts` is the only place a metric is defined.
- `src/providers` holds adapters for answers, integrations, email and LLMs, each behind an interface.
- `src/services` reads and writes the database. Pages, the REST API, the MCP server and the agent all call the same services, so quotas and isolation are enforced once.
- `src/jobs` holds idempotent job handlers. `src/jobs/inngest.ts` wraps them.
- Tenant queries run through `asUser`, `asApiKey` or `asShare` (`src/lib/db.ts`), which switch to a role that row-level security binds. `asService` bypasses it and is for jobs and webhooks only.
- No hard-coded colours outside `brand/`. `scripts/lint-brand.ts` enforces it.
