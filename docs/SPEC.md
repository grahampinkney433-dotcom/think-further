# Build prompt: Alugence AI Visibility

**How to use this file.** Open Claude Code on the `think-further` repo, start in plan mode, attach this file, and send:

> Read the attached spec in full. Follow section 1 and the repository rules in section 3. Set up the app branch, save the spec there as docs/SPEC.md, then start Phase 0 and stop at the Phase 0 gate. Do not change any existing branch.

Everything below is addressed to Claude Code.

---

## 1. Your role and working rules

You are the lead engineer on **Alugence AI Visibility**, a multi-tenant SaaS that shows a brand how AI assistants describe, rank and cite it, what to fix, and how many leads and how much revenue AI search produces. It sits behind registration and a Stripe paywall.

Commercial position: **every feature on every plan; plans differ only by volume.** Entry price is $10 a month against a market where most entry plans cost $29 to $125.

Rules:

1. Work through the phases in section 14 in order. At each gate, run the checks, show results, commit, and stop for approval.
2. First action: create `CLAUDE.md` (stack, commands, conventions, the rules in this section) and `docs/PARITY.md` (every ID in sections 5 and 6 with status `todo / in progress / done / blocked`, the file that implements it, and the test that proves it). Update both as you go.
3. An ID is `done` only when it works end to end with real or recorded provider data and has a passing test. A screen with mock data is not done. Demo data is allowed only in the seeded demo workspace and must be labelled as demo.
4. Never invent a metric. Every number in the UI must trace to stored evidence, and must be labelled **Observed**, **Declared** or **Estimated** (section 7).
5. Provider prices, API shapes and model names in this spec were checked in December 2026 and will drift. Read the provider's current docs before you code each integration. Keep prices and model IDs in config, never in code.
6. Never ask me to paste secrets into chat. Maintain `.env.example` and tell me which variables to set.
7. Do not copy any competitor's text, UI, logo or proprietary metric names. Build equivalent capability with our own design and naming.
8. If something here is impossible, non-compliant or uneconomic, say so, mark it `blocked` with the reason, and propose the nearest honest alternative. Do not quietly stub it.
9. Ask me only when a decision is costly to reverse. Otherwise choose, note it in `docs/DECISIONS.md`, and continue.

Known: domain `alugence.ai`, contact `hello@alugence.ai`, brand system in section 12. Still for me to supply: legal entity name and address, support email if different.

---

## 2. Users

- **Owner / SMB marketer:** wants a plain answer to "does AI recommend us, and is it making us money?"
- **SEO or PPC consultant / agency:** several clients, white-label reports, exports.
- **Ecommerce manager:** product-level visibility and AI revenue.
- **B2B marketing lead:** AI-sourced leads, pipeline and closed revenue.

Default to UK English and UK date formats. Support multiple currencies, languages and countries.

---

## 3. Architecture

### Where it lives: one repo, two separate branches

Repo: `grahampinkney433-dotcom/think-further`. I have chosen to keep the app here. This repo is **public**, its root is the live WordPress theme, and WP Pusher deploys that theme to the web server. These rules keep the two apart.

| Part | Runs at | Branch |
|---|---|---|
| The product: login, dashboards, billing, jobs, API | `app.alugence.ai`, hosted separately from WordPress | `ai-visibility-app` |
| Marketing: landing page, plan table, free checker | `alugence.ai` (WordPress) | `feature/ai-visibility-landing`, then a pull request into the deployed branch |

**Repository rules (mandatory)**
1. Create `ai-visibility-app` as an **orphan branch**: no shared history and no theme files, with the app at its root. If your environment only allows `claude/` branches, use `claude/ai-visibility-app` and tell me.
2. **Never merge the app branch into a theme branch, or the reverse.** App feature branches start from and merge back into `ai-visibility-app` only. Check the base of every pull request.
3. Do not change, rebase, rename or delete any existing branch, and do not change the repo's default branch.
4. Point the app host's production branch at `ai-visibility-app`. WP Pusher keeps its current branch.
5. Before the first push, check whether the repo is public. While it is, treat every commit as readable by competitors: no secrets, customer data, real provider responses containing personal data, or internal cost reports. Add secret scanning as a pre-commit hook and in CI, with GitHub push protection on. If a secret is ever committed, tell me to rotate it at once; deleting the commit is not enough.
6. Run no CI job with deployment secrets on pull requests from forks.
7. Add a proprietary "all rights reserved" licence file on the app branch. The theme's GPL licence stays on the theme branches. Do not copy theme PHP into the app.
8. Keep `CLAUDE.md` on the app branch with these rules at the top.

Do not embed the app in WordPress by iframe: login cookies and Stripe redirects become unreliable.

**WordPress work: after Phase 2, in its own session and branch**
- Ask me which branch WP Pusher deploys before starting. The README says `main`, but no `main` branch exists. Branch from the deployed branch and never push straight to it.
- Follow the theme's conventions: pages are defined in `inc/seo-spec.php`, templates live in `page-templates/`, styles use the tokens in `assets/css/main.css`.
- Add a product landing page at `/ai-visibility/` with the plan table, FAQ, methodology link and "Start free trial" going to `https://app.alugence.ai/signup?plan=starter`. Keep it distinct from the consultancy prices on `/pricing/`, and link the two.
- Add "Log in" to the header, linking to `https://app.alugence.ai/login`.
- Upgrade the existing checker at `/tools/ai-visibility-checker/` (`inc/ai-visibility-checker.php`) into the public snapshot. WordPress calls the app's snapshot API server-side with a scoped key held in `wp-config.php` or an environment variable. Remove its sample-data fallback in production: show "temporarily unavailable" instead.
- Pass UTM parameters and the snapshot ID to signup so the user's result is waiting in their account.
- Merge only when signup and payment work on the live app.
- The `feature/examples-hub` branch contains a URL assessor in `inc/assessor/`. Review its checks as a starting point for P31, and re-implement what is useful in TypeScript.

DNS: one record for `app`, added at the domain's DNS host. Give me the exact value. Do not touch existing records.

### Stack

| Layer | Default choice |
|---|---|
| Web app | Next.js (App Router), TypeScript strict, Tailwind, accessible component library |
| Database, auth | Supabase Postgres with row-level security on every tenant table, Supabase Auth |
| Jobs | Durable queue with retries, concurrency limits and cron (Inngest or Trigger.dev; compare current pricing and pick one) |
| Payments | Stripe Billing, Checkout, Customer Portal, Stripe Tax |
| Email | Resend or Postmark |
| Files | Supabase Storage (private buckets, signed URLs) |
| LLM analysis | Provider-agnostic gateway; a small, cheap model for extraction, a stronger one for drafts |
| Monitoring | Sentry, structured logs, uptime check |
| Tests | Vitest, Playwright, SQL tests for RLS |

Principles: provider adapters behind interfaces; idempotent jobs; raw answers stored immutably, derived metrics recomputable; every external call recorded in a cost ledger.

### Answer providers (the core of the unit economics)

Create `AnswerProvider` with `submit()`, `poll()`, `normalise()`, `estimateCost()` and `capabilities()`. Normalised output: answer text, rendered markdown, citations (URL, title, position), search fan-out queries where exposed, products shown, ads shown, engine, model or surface, country, language, timestamp, raw payload reference, cost.

| Surface | Default route | Indicative cost per answer |
|---|---|---|
| ChatGPT | DataForSEO LLM Scraper, standard queue | $0.0012 |
| Gemini | DataForSEO LLM Scraper, standard queue | $0.0012 |
| Google AI Mode | DataForSEO AI Mode SERP, standard queue | $0.0012 |
| Google AI Overviews | DataForSEO Organic SERP with AI Overview loaded, standard queue | $0.0012 |
| Perplexity | Perplexity Agent API with web search | about $0.006 |
| Claude, Grok, DeepSeek | Official APIs with web search where available | $5 to $10 per 1,000 searches plus tokens; check each |
| Copilot / Bing AI Mode | A compliant data vendor (for example cloro lists Bing AI Mode); evaluate terms | about $0.0016 |
| Meta AI, Mistral, Qwen, Naver, ERNIE | Adapter slot; enable when a compliant provider exists | n/a |

- **Always use the standard queue for scheduled runs.** Live mode costs about $0.004 and makes the $10 plan loss-making. Reserve live mode for the onboarding snapshot and on-demand checks that spend credits.
- Label API-derived answers as "API" and interface-derived ones as "Interface". They can differ from what a user sees.
- Before launch, produce `docs/PROVIDER_TERMS.md` listing each provider's terms on resale, storage and display, with anything a lawyer should review.
- Do not write our own scraper of logged-in AI products, and do not bypass bot protection.
- Deduplicate: if two tenants track the same prompt, engine, country and language on the same day, share the raw answer and analyse it separately. Never reveal that another tenant tracks it. Exclude any prompt that contains tenant-private data.

---

## 4. Metrics: define once, in one module, with unit tests

- **Mention rate** = answers mentioning the brand / valid answers.
- **Citation rate** = answers citing an owned domain / valid answers that contain citations.
- **Share of voice** = brand mentions / all tracked-brand mentions, plus a position-weighted version.
- **Average position** = mean order of first mention among brands, only where mentioned.
- **Sentiment** = -1 to 1 with the supporting quote stored.
- **Recommendation rate** = answers that actively recommend the brand, not just mention it.
- **Accuracy rate** = checked claims that match the brand's fact sheet.
- **Alugence Score (0 to 100)** = weighted blend of mention, citation, position, sentiment and recommendation. Show the weights and allow users to change them.
- **Opportunity score** = demand x commercial value x visibility gap x ease of winning.

AI answers vary run to run, so show sample size and a 95% Wilson interval on every rate, and suppress up/down arrows when intervals overlap. Exclude failed runs from denominators and show the failure rate. When a provider or model version changes, annotate the chart.

---

## 5. Feature parity: nothing may be missing

"Seen in" lists examples, not an exhaustive map. All rows are in scope.

### Tracking
| ID | Feature | Seen in |
|---|---|---|
| P01 | Scheduled prompt tracking across engines, daily or weekly | All |
| P02 | Engines from section 3, chosen per project | All |
| P03 | Country, region and language targeting; local (city-level) tracking | Peec, Profound, ZipTie |
| P04 | Full stored answer with history, highlighted mentions and a diff between runs | ZipTie, Surfer |
| P05 | Downloadable answer snapshot image rendered from the stored answer, labelled as a render | ZipTie |
| P06 | Topics, tags, categories, branded/non-branded and intent classification, funnel stage | Peec, ZipTie |
| P07 | Bulk import (CSV, paste), bulk edit, pause, archive | Peec, Scrunch |
| P08 | Sub-brands, product lines and multiple owned domains | Peec, Semrush Enterprise AIO |
| P09 | On-demand re-check | Market standard |
| P10 | Anonymous public snapshot check for lead generation | Searchable, Semrush |

### Measurement
| ID | Feature | Seen in |
|---|---|---|
| P11 | Visibility score, mention rate, share of voice, position, trends | All |
| P12 | Sentiment with evidence | Peec, Otterly, Surfer, Semrush |
| P13 | Unlimited competitors, auto-suggested, with benchmark and head-to-head views | Peec, Adobe, Semrush |
| P14 | Composite per-prompt priority score | ZipTie |
| P15 | Brand perception: attributes AI associates with the brand, custom attributes | Peec, Semrush |
| P16 | Objections AI raises about the brand | Peec |
| P17 | Fact-checking of AI claims against a brand fact sheet, with wrong-claim alerts | Peec, Scrunch |
| P18 | Lift analysis: before/after a change, with a predictor | Peec, Semrush Enterprise AIO |
| P19 | Industry benchmarks and category leaderboards from pooled, anonymised public answers | Semrush, Ahrefs |

### Prompt discovery
| ID | Feature | Seen in |
|---|---|---|
| P20 | AI prompt and keyword demand estimates | Profound, Peec, Semrush, Ahrefs |
| P21 | Research any brand or topic without setup, using a licensed mentions database | Ahrefs, Semrush |
| P22 | Prompt suggestions from URL, keywords, Search Console and competitors | ZipTie, Adobe, Peec |
| P23 | Personas applied to prompts | Peec, Scrunch, Bluefish |
| P24 | Query fan-out: the sub-queries engines run, with coverage per sub-query | Surfer, Peec, Semrush Enterprise AIO |

### Sources
| ID | Feature | Seen in |
|---|---|---|
| P25 | Domain-, subdomain- and URL-level citation analytics, citation share | All |
| P26 | Source classification: owned, competitor, editorial, review, forum, video, reference, marketplace | Peec |
| P27 | Mention gap and citation gap versus competitors | Surfer, Peec, Ahrefs |
| P28 | Outreach list from gap sources, with status tracking and draft pitches | Market extension |
| P29 | YouTube, Reddit and TikTok brand-mention monitoring | Ahrefs |
| P30 | Search demand and web mentions alongside AI visibility | Ahrefs, Semrush |

### Technical and site
| ID | Feature | Seen in |
|---|---|---|
| P31 | Page-level audit: crawlability, extractability, structure, schema, freshness, authorship, evidence, rendering without JavaScript | Otterly, Searchable, Semrush |
| P32 | Site-wide crawl, issue list, scheduled re-crawl, fix verification | Searchable, Semrush |
| P33 | AI crawler access check for 40+ bots: robots.txt, status codes, CDN/WAF blocks | Peec |
| P34 | Bot analytics from logs: Cloudflare, CloudFront, Fastly, Akamai, Google Cloud, Vercel, Netlify, WordPress, webhook, file upload. Verify bots by published IP ranges or reverse DNS, not user agent alone | Profound, Peec, Adobe, Otterly |
| P35 | AI referral traffic from GA4 and logs | Searchable, Peec, Adobe |
| P36 | Schema and `llms.txt` generators. State plainly that `llms.txt` has no proven effect on visibility | Market standard |
| P37 | Edge optimisation: serve agent-friendly rendering of the same content via a Cloudflare Worker first, with preview, deploy, rollback and audit log | Adobe, Scrunch |
| P38 | Browser extension: is this page citable? | Adobe |

P37 guardrail: the agent version must be materially the same content as the human version. No cloaking, hidden claims or altered prices. Enforce with an automated similarity check that blocks deployment.

### Action and content
| ID | Feature | Seen in |
|---|---|---|
| P39 | Prioritised recommendations across site, owned content, earned media and wrong claims | Peec, Adobe, Otterly |
| P40 | Content briefs per page and section | ZipTie, Peec |
| P41 | Article drafting, optimisation of existing pages, FAQs, summaries, comparison tables | Searchable, Profound, Adobe |
| P42 | Content editor with live score, entity and question coverage | Surfer |
| P43 | Publishing to WordPress, Shopify and Webflow as drafts, plus Google Docs export | Profound, Surfer |
| P44 | AI agent chat over the workspace: company context, memory, reusable skills | Peec, Searchable, Profound |
| P45 | Workflow builder: trigger, steps, approval, output; plus bulk runs in a grid | Profound |
| P46 | Task board with owner, due date and proof of completion; Trello export | Market standard |

### Commerce and ads
| ID | Feature | Seen in |
|---|---|---|
| P47 | Catalogue import: Shopify, WooCommerce, Merchant Center feed, CSV | Peec |
| P48 | SKU-level visibility, price shown, merchant shown, position, shopping fan-outs | Profound, Peec, Searchable, Semrush Enterprise AIO |
| P49 | AI shopping agent readiness audit | Searchable |
| P50 | Library of ads shown in AI answers for tracked prompts | Peec, Searchable |

### Reporting and platform
| ID | Feature | Seen in |
|---|---|---|
| P51 | Custom dashboards, saved views, date comparison, annotations | Peec |
| P52 | Shareable read-only links with expiry and password | Peec |
| P53 | Scheduled PDF and email reports, white label | Searchable |
| P54 | Alerts by email, Slack and webhook: visibility drop, competitor overtakes, new negative claim, lost citation, bot blocked | Market standard |
| P55 | CSV and JSON export, REST API, MCP server, Looker Studio connector | Peec, Otterly, Searchable, Profound |
| P56 | Projects/workspaces, unlimited seats, roles, client-only role, agency overview | Searchable, Peec |
| P57 | GA4, Search Console and Adobe Analytics connections | Adobe, Semrush Enterprise AIO, Searchable |
| P58 | SSO/SAML, audit log, data retention controls | Profound, Peec, Searchable |
| P59 | Embedded help, glossary, onboarding checklist, demo workspace | Market standard |

### What code alone cannot match (be honest in product and marketing)
- **Consumer prompt panels.** Profound and Evertune use panels of real user prompts. Use licensed demand and mentions data and call it "estimated demand".
- **Indexes of hundreds of millions of prompts.** P21 uses DataForSEO's LLM Mentions database (it states 280M+ prompts). It costs about $0.10 per request plus rows, so meter it and cache for 7 days.
- **SOC 2 and ISO 27001.** These are audits, not features. Build the controls and never display a badge we have not earned.

---

## 6. What makes Alugence different

Parts of this exist elsewhere: AthenaHQ links AI visibility to Shopify and GA4 revenue, and HubSpot uses CRM data to inform prompts. Do not claim to be "the only" or "first". The defensible position is the full combination, transparent and at $10.

### D1. AI Revenue and Lead Share (flagship)
- **AI revenue share** = AI-attributed revenue / total revenue. Same for leads, qualified leads, pipeline and closed revenue.
- Break down by engine, landing page, product, segment, new versus returning, and first/last/any touch.
- Quality comparison against organic, paid and direct: conversion rate, order value, lead-to-sale rate, margin and lifetime value.
- **Prompt value:** estimate the revenue influence of a prompt by joining cited landing pages, engine and segment. Always labelled Estimated.
- **Revenue at risk / to win:** demand x visibility gap x click rate x conversion rate x order value, shown as a low-to-high range with editable assumptions.
- **Share of AI market revenue:** the same model applied to tracked competitors. Always Estimated, with the method one click away.

### D2. First-party personalisation
- Connect HubSpot, Shopify, WooCommerce, CSV upload; then Salesforce and Klaviyo.
- Build segments from real customers (category, value band, region, industry, new/repeat) and turn them into personas grounded in data.
- Generate prompts from the questions customers actually ask: Search Console queries, on-site search, support tickets, reviews, sales-call transcripts, Google Ads search terms.
- Weight visibility by segment value: "visible in 62% of prompts from your top-value segment, 18% elsewhere".
- Personalise recommendations with margin, stock and lead-quality data. Never recommend pushing an out-of-stock or loss-making item.

### D3. Paid and AI together
- Read-only Google Ads connection. Show where paid spend overlaps with strong AI visibility, and where AI is weak and paid should cover.
- Convert high-value search terms into tracked prompts.
- Recommendations only. Never change bids or budgets, and suggest a test rather than a cut.

### D4. Your brand on it
- This is the *customer's* branding on reports, shared dashboards and report emails. The app itself always stays in Alugence branding (section 12).
- Logo, colours, fonts, report cover, email sender name and custom domain for reports. **On every plan**, including $10. "Powered by Alugence" is removable from the third tier up.
- Brand kit: tone of voice, approved claims, banned phrases, fact sheet. Applied to all generated content.
- Personalised home view by role: owner, marketer, agency, ecommerce.

### D5. Proof, not just scores
- **Change log to outcome:** record a change, re-test affected prompts, compare with a matched control group of prompts, and report lift with an interval.
- **Evidence trail:** click any number to see the answers behind it.
- **Confidence labels** throughout.

### D6. Correction desk
Detect wrong claims (price, opening hours, discontinued products), trace them to the likely source, draft the fix or outreach, and track until answers change.

### D7. The Monday brief
One email: what changed, what it is worth, and the three jobs to do this week. Written in plain English, no jargon.

---

## 7. How attribution works

Three evidence layers, stored separately and **never silently summed**.

**Observed**
- GA4 Data API: sessions, key events, revenue by source. GA4 added an "AI Assistant" default channel in May 2026. Supplement with our own maintained referrer list and `utm_source=chatgpt.com`.
- Optional first-party script (cookieless by default, consent-aware) capturing AI referrer and landing page and passing them into hidden form fields.
- Order and CRM records joined by order ID, lead ID or a salted hash made server-side.

**Declared**
- "How did you hear about us?" field for forms and post-purchase pages, with AI assistant options and free-text classification. Provide a WordPress plugin, Shopify snippet and plain HTML embed.

**Estimated**
- Correlate visibility changes with branded search, direct traffic and sales, using holdout prompts and seasonality control. Show a range. If there is not enough data, say "not enough data" instead of a number.

Required UI caveats:
- GA4 places Google AI Overviews and AI Mode clicks in Organic Search, so they cannot be separated reliably. Do not pretend otherwise.
- Some AI apps and browsers strip referrers, so Observed is a floor, not a total.

Deduplicate an order or lead that is both Observed and Declared, and show the overlap. Provide currency conversion, refunds, attribution-window settings and a reconciliation view against GA4 and the store.

---

## 8. Privacy and security

- UK GDPR and EU GDPR by design. We are a processor for customer data. Draft (for legal review) a privacy notice, DPA, sub-processor list, cookie notice and terms.
- **Data minimisation:** import only needed fields. Aggregate segments to at least 20 people. Never send names, emails, phone numbers or raw order rows to an LLM. Redact transcripts and tickets before analysis.
- Never put personal data in tracked prompts. Add an automated check that blocks it.
- OAuth with least-privilege, read-only scopes. Encrypt tokens with a key held outside the database. One-click disconnect, export and delete.
- RLS on every tenant table, plus tests proving tenant A cannot read tenant B through the app, API, MCP server, shared links or agent.
- Treat AI answers, crawled pages and uploaded files as untrusted: sanitise HTML, and defend extraction and agent prompts against injection. Agent tools are read-only unless the user approves an action.
- Crawler and webhook URLs: block private IP ranges and redirects to them (SSRF). Respect robots.txt and rate limits; only crawl verified domains beyond the free snapshot.
- Rate limiting, CSRF protection, security headers, secret scanning, dependency audit, verified webhooks, backups with a tested restore.

**Start early, long lead time:** Google OAuth verification for Analytics, Search Console and Ads scopes; Google Ads developer token; Shopify and HubSpot app review. List requirements in `docs/LAUNCH_BLOCKERS.md` in Phase 0. Provide CSV import so the product is useful before approvals land.

---

## 9. Plans and paywall

| | Trial | Starter | Growth | Agency |
|---|---|---|---|---|
| Price | 7 days free | **$10/month** | $39/month | $99/month |
| Prompts, daily on 4 core engines | 10 | 20 | 75 | 200 |
| Perplexity | Once | Weekly | Weekly | Weekly |
| Projects | 1 | 1 | 3 | 15 |
| Countries | 1 | 1 | 5 | Unlimited |
| Competitors, seats | Unlimited | Unlimited | Unlimited | Unlimited |
| Page audits per month | 25 | 100 | 1,000 | 5,000 |
| Action credits per month | 20 | 50 | 300 | 1,000 |
| Data retention | Trial | 12 months | 24 months | 36 months |
| All features in sections 5 and 6 | Yes | Yes | Yes | Yes |

Core engines: ChatGPT, Gemini, Google AI Overviews, Google AI Mode. Other engines, on-demand checks, drafts and brand research spend action credits. Set credit costs so that a fully spent allowance stays inside the cost caps in section 10.

- All prices above are **approved**, and all four go live at launch. Keep every price and limit in config.
- Prices exclude VAT/sales tax; use Stripe Tax. Show a GBP option from config.
- Annual billing: 2 months free, behind a flag.
- Edge deployment, SSO and bot-log ingestion are available to all but have fair-use volume limits.

**Paywall flow**
1. Visitor runs a public snapshot: one brand, 3 prompts, 2 engines, rate-limited by IP, domain and Turnstile. Shows the headline score only.
2. Registration (email verification or Google sign-in) unlocks the full snapshot.
3. Stripe Checkout starts the 7-day trial with a card. Clearly state the date and amount of the first charge, email a reminder 2 days before, and make cancelling one click in the portal.
4. Without a live trial or subscription, users can reach only the snapshot, billing, settings, export and account deletion.
5. Failed payment: 7-day grace with tracking paused after day 3, then read-only. Keep data for 60 days after cancellation, then delete.

**A card is required to start the trial (approved).** Keep it as a config switch. One trial per verified domain and payment fingerprint. Enforce access and quotas **server-side** from Stripe webhook state, not client state. Webhooks must be signed, idempotent and safe out of order.

---

## 10. Unit economics: enforce in code

Modelled monthly cost at full use, standard queue, $0.0012 per core answer, $0.0005 per answer for analysis, $0.0057 per Perplexity answer, and card fees assumed at 2.9% + $0.30:

| Plan | Core answers | Total variable cost | Gross margin |
|---|---|---|---|
| Trial (whole trial) | 280 | about $0.64 | n/a |
| Starter $10 | 2,400 | about $5.51 | about 45% |
| Growth $39 | 9,000 | about $19.74 | about 49% |
| Agency $99 | 24,000 | about $52.34 | about 47% |

These exclude hosting, support, tax and fully spent action credits beyond a small allowance ($0.30, $1 and $3). The same Starter plan on live mode costs about $12.23, a loss.

Build:
- `cost_ledger` row for every external call, by tenant, project, feature and provider.
- Hard monthly cost cap per plan (Starter $6 excluding card fees). At 80%, alert me. At 100%, stop paid extras and keep only scheduled tracking within quota.
- Global daily spend cap with a kill switch.
- Admin dashboard: margin per tenant, cost per engine, failures, trial conversion, churn.
- Batch and cache analysis. Use rules for exact brand and URL matches and a cheap model only for judgement (sentiment, recommendation, claims). Validate with a schema and retry once.
- `scripts/simulate-costs.ts` that recomputes this table from config. Fail CI if Starter's modelled margin falls below 35%.

---

## 11. Data model (starting point)

`organisations, members, projects, brands, brand_aliases, domains, competitors, brand_kits, brand_facts, personas, segments, prompts, prompt_tags, prompt_schedules, runs, answers, mentions, citations, sources, fanout_queries, claims, claim_checks, products, product_mentions, ad_observations, audits, audit_issues, bot_hits, referral_sessions, leads, orders, attributions, declared_sources, recommendations, tasks, changes, experiments, content_items, workflows, workflow_runs, agent_threads, integrations, reports, share_links, alerts, plans, subscriptions, usage_counters, credit_ledger, cost_ledger, api_keys, webhooks, audit_log`

Partition `answers`, `mentions`, `citations` and `bot_hits` by month. Store large raw payloads in object storage. Pre-aggregate daily metrics so dashboards load in under 2 seconds with 12 months of data.

---

## 12. UX

Navigation: **Home, Visibility, Prompts, Sources, Revenue, Actions, Content, Site, Products, Reports, Settings.** Agent available everywhere.

- Home answers four questions in order: Are we visible? Is it making money? What changed? What do we do next?
- Onboarding under 3 minutes: enter domain, confirm auto-detected brand, competitors and 10 suggested prompts, see first live results while the rest run.
- Empty, loading, partial, error and stale states for every view. Show "last updated" on all data.
- Mobile-friendly, WCAG 2.2 AA, dark and light modes, keyboard accessible, colour never the only signal.
- Design: confident, editorial, uncluttered. Avoid generic AI-dashboard styling and purple gradients.
- Plain language first, with definitions on hover.

### Alugence brand system v1.0 (mandatory)

Source of truth: `assets/css/main.css` and `assets/img/*.svg` in this repo on branch `claude/think-further-website-at6y5o`. In Phase 1, copy the five official SVGs unchanged (`alugence-lockup-dark-bg`, `-light-bg`, `-mono`, `alugence-mark`, `alugence-wordmark`) and create `brand/tokens.css` from the values below. Every component, email, PDF, chart, Stripe page and the browser extension uses these tokens. No hard-coded colours elsewhere; add a lint rule.

| Token | Value | Use |
|---|---|---|
| Ink | `#0B0D12` | Text, sidebar, dark-mode background |
| Ink 2 | `#20242E` | Dark-mode cards |
| Paper | `#F6F7F9` | Light-mode background |
| White | `#FFFFFF` | Light-mode cards |
| Mist | `#E6E8EE` | Borders, dividers |
| Muted text | `#464C59` on light, `#9AA0AE` on dark | Secondary text |
| Signal Indigo | `#2B34E0`, hover `#1B1F8F` | Primary buttons, links, active state on light |
| Volt | `#CDF94E`, hover `#BDEC3C`, with Ink text | One key action per view, such as "Start trial" or "Upgrade". Never above 10% of a screen |
| Beam | `#29D3C2` on dark, `#0B7768` on light | AI-search accent. This product belongs to that arm, so use it for headline emphasis and the user's own brand in charts |

- **Usage:** 60% neutrals, 30% Ink/Indigo, 10% accent.
- **Contrast traps:** Indigo on Ink is only 2.5:1, so use Beam or white for links on dark. Volt and bright Beam fail as text on white. `#9AA0AE` fails as text on white.
- **Type:** Space Grotesk 500 to 600 for headings and big numbers, letter-spacing -0.02em; IBM Plex Sans for body and tables, 17px marketing, 15px in dense app views; IBM Plex Mono for labels, 12px, uppercase, 0.16em spacing. Self-host the fonts. Tabular figures in tables.
- **Shape:** 8-pt spacing, 6px radius for controls, 16px for cards, one shadow: `0 1px 2px rgba(11,13,18,.04), 0 12px 32px -18px rgba(11,13,18,.18)`.
- **Motifs:** the forward arrow from the mark, a fine grid. Use sparingly, never behind data.
- **Charts:** own brand in Beam, thicker line; competitors in distinct neutrals and Indigo tints with direct labels. Status colours (good, warning, bad) are separate tokens with an icon and text; Volt never means "good".
- **Product name:** "Alugence AI Visibility", set after the lockup. Do not redraw or recolour the logo.
- **Also branded:** favicon and app icons, sign-in screens, Supabase auth emails, Stripe Checkout, portal and invoices, transactional emails, 404 and maintenance pages, social sharing images, docs.

**Phase 1 brand check:** build a `/styleguide` route showing tokens, buttons, forms, tables, cards, charts and states in light and dark. Screenshot it beside the live alugence.ai homepage for my approval before building feature screens.

---

## 13. Public pages

On WordPress: landing, plans, features, methodology (formulas and limitations), free snapshot, legal pages. On the app domain or a docs subdomain: docs, API reference, changelog, security, status. Comparison pages must be factual, dated, sourced and reviewed by me before publishing. No fake testimonials, logos, user counts or ratings.

---

## 14. Phases and gates

**Phase 0: verify and plan.** Re-check the live product, docs and changelog pages of Adobe Brand Visibility (formerly LLM Optimizer), Peec AI, Profound, Searchable, Semrush (AI Visibility Toolkit and Enterprise AIO), Ahrefs Brand Radar, Surfer, Otterly AI and ZipTie, then Scrunch, AthenaHQ, Evertune, HubSpot AEO, Goodie, Bluefish, Promptwatch, AirOps, Similarweb and SE Ranking. Add any missing feature to `PARITY.md` with a source URL and date. Verify provider prices, terms and quotas. Deliver architecture, schema, cost simulation, launch blockers and risks.
*Gate: I approve the plan and parity list.*

**Phase 1: foundation.** App branch, CI, environments, brand tokens and `/styleguide`, auth, organisations, roles, RLS, all four Stripe plans, paywall, quotas, cost ledger, admin.
*Gate: I approve the styleguide; a test card goes trial to paid to failed to cancelled correctly; tenant isolation tests pass.*

**Phase 2: tracking core.** Provider adapters, scheduler, extraction, metrics, prompts, competitors, answers, sources, onboarding, snapshot. P01 to P14, P22, P25 to P27.
*Gate: a real brand tracked for 3 days. Hand-label 100 answers: at least 95% precision and recall on mentions, 85% agreement on sentiment. Actual cost within 15% of the model.*

**Phase 3: money.** GA4, Search Console, Shopify, WooCommerce, HubSpot, CSV, declared source, attribution, D1 to D3. P35, P57.
*Gate: totals reconcile with GA4 and store test data; every figure carries an evidence label.*
**Private beta can start here.**

**Phase 4: act.** Audits, bot analytics, recommendations, briefs, editor, publishing, tasks, corrections, lift. P15 to P18, P28, P31 to P36, P39 to P43, P46, D5, D6.
*Gate: an issue goes from detection to fix to verified result.*

**Phase 5: report and personalise.** Dashboards, white label, PDFs, alerts, shares, exports, API, MCP, Looker Studio. P51 to P56, P59, D4, D7.
*Gate: a branded report is delivered by schedule; API and MCP respect quotas and isolation.*

**Phase 6: parity completion.** Everything outstanding: P19 to P21, P23, P24, P29, P30, P37, P38, P44, P45, P47 to P50, P58.
*Gate: no `todo` in PARITY.md; every `blocked` row has a reason I have accepted.*

**Phase 7: launch.** Security review, load test (500 tenants at Starter limits), restore test, accessibility audit, WordPress landing page and upgraded checker, legal pages, docs, monitoring, runbooks.
*Gate: launch checklist signed off.*

At every gate report: what works, what does not, test results, actual cost against model, decisions needed.

---

## 15. Definition of done

- A new user can go from landing page to first real insight in under 5 minutes.
- Every parity and differentiator ID is done or explicitly accepted as blocked.
- App, emails, reports and checkout match the Alugence brand system in light and dark.
- Paywall cannot be bypassed through UI, API, MCP or shared links.
- Starter stays profitable at full use on measured costs.
- No unlabelled estimate, invented number or mock data in production.

Begin with Phase 0.
